import { NextResponse } from "next/server";
import PdfParse from "pdf-parse";
import mammoth from "mammoth";
import WordExtractor from "word-extractor";
import { getAuthenticatedUser } from "@/lib/server/auth";
import {
  chatCompletion,
  countModelCalls,
  HOURLY_MODEL_CALL_LIMITS,
  LARGE_MODEL,
  TOO_MANY_MODEL_CALLS_MESSAGE,
} from "@/lib/server/openai";
import { getSupabaseAdminClient } from "@/lib/server/subscriptions";
import {
  extractCandidateEmail,
  extractCandidateName,
  extractContactLines,
  extractContactLocation,
  extractExternalLinks,
} from "@/lib/server/resume-contact";
import {
  estimateTotalExperienceYears,
  extractExperienceSectionText,
  MONTH_TOKEN_PATTERN,
  PRESENT_TOKEN_PATTERN,
  RANGE_SEPARATOR_PATTERN,
} from "@/lib/server/resume-dates";

const extractor = new WordExtractor();
const SUPPORTED_FORMATS = ["pdf", "doc", "docx"];
const PROFILE_LINK_DOMAINS = {
  behance: ["behance.net"],
  github: ["github.com"],
  linkedin: ["linkedin.com"],
};
const NON_PORTFOLIO_DOMAINS = [
  "linkedin.com",
  "github.com",
  "behance.net",
  "dribbble.com",
  "medium.com",
  "gitlab.com",
  "kaggle.com",
  "leetcode.com",
  "hackerrank.com",
  "calendly.com",
  "zoom.us",
  "teams.microsoft.com",
  "meet.google.com",
  "docs.google.com",
  "drive.google.com",
  "dropbox.com",
];

const normalizeText = (value = "") =>
  value
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]+/g, " ")
    .trim();

const ensureString = (value = "") =>
  typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";

// Some PDFs encode the name header with no real spaces between words (tight
// kerning / glyph-positioned text). When extraction yields a glued, camelCase
// run like "AleenaMariamBenny", restore the word boundaries defensively.
const restoreNameSpacing = (value = "") => {
  const name = ensureString(value);
  if (!name || /\s/.test(name)) return name;
  if (!/[a-z][A-Z]/.test(name)) return name;
  return name.replace(/([a-z])([A-Z])/g, "$1 $2").trim();
};

const extractFirstJsonObject = (text = "") => {
  const start = text.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    const char = text[index];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (char === "\\") {
      escaped = true;
      continue;
    }

    if (char === '"') {
      inString = !inString;
      continue;
    }

    if (inString) continue;

    if (char === "{") depth += 1;
    if (char === "}") depth -= 1;

    if (depth === 0) {
      return text.slice(start, index + 1);
    }
  }

  return null;
};

const stripTrailingUrlPunctuation = (value = "") =>
  value.replace(/^[<(]+/g, "").replace(/[)\].,;:!?]+$/g, "");

const normalizeProfileUrl = (value = "") => {
  const trimmed = stripTrailingUrlPunctuation(ensureString(value));
  if (!trimmed || /\s/.test(trimmed)) return "";
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^www\./i.test(trimmed)
    ? `https://${trimmed}`
    : trimmed.includes(".")
    ? `https://${trimmed}`
    : "";

  if (!withProtocol) return "";

  try {
    const parsed = new URL(withProtocol);
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
};

const hostMatches = (host = "", domain = "") =>
  host === domain || host.endsWith(`.${domain}`);

const urlMatchesDomains = (url = "", domains = []) => {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return domains.some((domain) => hostMatches(host, domain));
  } catch {
    return false;
  }
};

const normalizeDomainUrl = (value = "", domains = []) => {
  const url = normalizeProfileUrl(value);
  return url && urlMatchesDomains(url, domains) ? url : "";
};

const normalizePortfolioUrl = (value = "") => {
  const url = normalizeProfileUrl(value);
  if (!url) return "";
  if (urlMatchesDomains(url, NON_PORTFOLIO_DOMAINS)) return "";
  const path = decodeURIComponent(new URL(url).pathname).toLowerCase();
  if (/(^|\/)(resume|cv)(\/|$)|(?:resume|cv)\.pdf$/i.test(path)) return "";
  return url;
};

const normalizeExperienceYears = (value) => {
  const rawValue = ensureString(value);
  const numeric = Number(rawValue) || Number(rawValue.match(/\d+(?:\.\d+)?/)?.[0]);
  if (!Number.isFinite(numeric) || numeric < 0) return "";
  return String(Math.round(numeric));
};

const sanitizeProfile = (profile = {}) => {
  const currentDesignation = ensureString(profile.currentDesignation);
  const currentOrganization = ensureString(profile.currentOrganization);
  const modelHeadline = ensureString(profile.headline);
  const headline =
    currentDesignation && currentOrganization
      ? `${currentDesignation} @ ${currentOrganization}`
      : modelHeadline.includes("@")
      ? modelHeadline
      : "";

  return {
    fullName: restoreNameSpacing(profile.fullName),
    email: ensureString(profile.email),
    phone: ensureString(profile.phone),
    headline,
    behance: normalizeDomainUrl(profile.behance, PROFILE_LINK_DOMAINS.behance),
    github: normalizeDomainUrl(profile.github, PROFILE_LINK_DOMAINS.github),
    linkedin: normalizeDomainUrl(profile.linkedin, PROFILE_LINK_DOMAINS.linkedin),
    portfolio: normalizePortfolioUrl(profile.portfolio),
    otherLink: normalizeProfileUrl(profile.otherLink),
    city: ensureString(profile.city),
    country: ensureString(profile.country),
    experienceYears: normalizeExperienceYears(
      profile.experienceYears ?? profile.experience_years
    ),
  };
};

// A role title in a work-history line, for the profile's headline.
const ROLE_TITLE_RE =
  /\b(engineer|developer|programmer|manager|designer|analyst|consultant|intern|trainee|lead|officer|executive|director|head|specialist|coordinator|assistant|associate|architect|scientist|administrator|founder|teacher|lecturer|nurse|accountant|recruiter|writer|editor|marketer|representative|technician|supervisor|tester)\b/i;
const CURRENT_ROLE_RE = /\b(present|current|ongoing|now|to\s+date|till\s+date)\b/i;
const DATE_PATTERN = `(?:(?:${MONTH_TOKEN_PATTERN})[\\s.,]*)?(?:\\d{1,2}[/-])?\\d{4}`;
const DATE_RANGE_SOURCE = `${DATE_PATTERN}${RANGE_SEPARATOR_PATTERN}(?:${PRESENT_TOKEN_PATTERN}|${DATE_PATTERN})`;
const DATE_RANGE_RE = new RegExp(DATE_RANGE_SOURCE, "i");
const DATE_RANGES_RE = new RegExp(DATE_RANGE_SOURCE, "gi");
const DATE_WORDS_RE = new RegExp(`\\b(?:${MONTH_TOKEN_PATTERN}|${PRESENT_TOKEN_PATTERN})\\b`, "gi");
const isDateOnly = (segment = "") => !/[a-z]/i.test(segment.replace(DATE_WORDS_RE, ""));
const ROLE_SEGMENT_SPLIT_RE = /\s*(?:\||·|•|—|–|\t| {2,}| - |,| at | @ )\s*/i;
const WORK_ARRANGEMENT_RE = /^(remote|hybrid|on-?site|full[- ]time|part[- ]time|contract|freelance)$/i;

/**
 * The title and employer of the current role (the latest, when none says
 * "Present"), read from the line with its dates and the lines around it.
 * Both empty unless each can be told apart with confidence.
 */
const extractCurrentRole = (resumeText = "", location = "") => {
  const none = { designation: "", organization: "" };
  const lines = extractExperienceSectionText(resumeText)
    .text.split("\n")
    .map((line) => line.trim());
  let datedLine = lines.findIndex((line) => DATE_RANGE_RE.test(line) && CURRENT_ROLE_RE.test(line));
  if (datedLine < 0) datedLine = lines.findIndex((line) => DATE_RANGE_RE.test(line));
  if (datedLine < 0) return none;

  const locationParts = new Set(
    location
      .split(",")
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean)
  );
  // The dated line first, then the lines above it, then the ones below.
  const segments = [datedLine, datedLine - 1, datedLine - 2, datedLine + 1, datedLine + 2]
    .map((index) => lines[index] || "")
    .filter((line) => line && !/^[-*•·▪◦]/.test(line) && line.length <= 120)
    .flatMap((line) =>
      line
        .replace(DATE_RANGES_RE, " ")
        .split(ROLE_SEGMENT_SPLIT_RE)
        .map((segment) => segment.replace(/^[()[\]\s]+|[()[\]\s]+$/g, ""))
    )
    .filter(
      (segment) =>
        segment.length >= 2 &&
        segment.split(/\s+/).length <= 6 &&
        !isDateOnly(segment) &&
        !locationParts.has(segment.toLowerCase()) &&
        !WORK_ARRANGEMENT_RE.test(segment)
    );
  const designation = segments.find((segment) => ROLE_TITLE_RE.test(segment));
  const organization =
    designation && segments.find((segment) => segment !== designation && !ROLE_TITLE_RE.test(segment));
  return designation && organization ? { designation, organization } : none;
};

// Country names in English, for telling "Kochi, India" (a country) from
// "Austin, TX" or "Pune, Maharashtra" (a region) in the candidate's location.
const COUNTRY_NAMES = (() => {
  const names = new Set(["usa", "us", "u.s.", "u.s.a.", "uk", "u.k.", "uae"]);
  try {
    const regions = new Intl.DisplayNames(["en"], { type: "region" });
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (const first of letters) {
      for (const second of letters) {
        const name = regions.of(`${first}${second}`);
        if (name && name !== `${first}${second}`) names.add(name.toLowerCase());
      }
    }
  } catch {
    // No region names here; only the abbreviations above are recognized.
  }
  return names;
})();

const PHONE_RE = /\+?\(?\d[\d\s().-]{7,}\d/g;
const YEAR_RANGE_RE = /^(19|20)\d{2}\s*[-–—]\s*(19|20)\d{2}$/;

/**
 * The profile fields, read from the resume by rule rather than by a model:
 * the same contact rules the optimizer uses, and the analyzer's count of
 * experience from dated work history. Anything that can't be read with
 * confidence comes back empty, for the candidate to fill in.
 */
const extractProfileFromText = (resumeText = "") => {
  // parsePdf appends every link in the file as a "Profile Links:" line, which
  // in a short resume can land among the first lines; it isn't the header.
  const head = resumeText
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !/^profile links:/i.test(line))
    .slice(0, 15);
  const name = extractCandidateName(resumeText);
  // A name set in capitals ("JOHN DOE") is a heading style, not its spelling.
  const fullName =
    name === name.toUpperCase()
      ? name.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (match, before, letter) => before + letter.toUpperCase())
      : name;

  // In the header only, so a date range further down is never read as one.
  const phone =
    head
      .flatMap((line) => line.match(PHONE_RE) || [])
      .map((match) => match.trim())
      .find((match) => {
        const digits = match.replace(/\D/g, "").length;
        return digits >= 9 && digits <= 15 && !YEAR_RANGE_RE.test(match);
      }) || "";

  // Links from the header, plus any whose address carries part of the
  // candidate's name (a personal site listed further down). Other links in
  // the body are usually employers' or projects', never the portfolio.
  const nameTokens = fullName
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((token) => token.length >= 3);
  const headLinks = extractExternalLinks(head.join("\n"));
  const allLinks = [
    ...headLinks,
    ...(resumeText.match(/https?:\/\/[^\s<>()|]+/gi) || []),
  ].map((url) => normalizeProfileUrl(url)).filter(Boolean);
  const linkFor = (domains) => allLinks.find((url) => urlMatchesDomains(url, domains)) || "";
  const personal = allLinks.filter((url) => {
    if (headLinks.some((link) => normalizeProfileUrl(link) === url)) return true;
    const host = new URL(url).hostname.toLowerCase();
    return nameTokens.some((token) => host.includes(token));
  });
  const knownProfiles = Object.values(PROFILE_LINK_DOMAINS).flat();
  const portfolio = personal.map((url) => normalizePortfolioUrl(url)).find(Boolean) || "";
  const otherLink =
    personal.find(
      (url) => url !== portfolio && !urlMatchesDomains(url, knownProfiles)
    ) || "";

  const location = extractContactLocation(extractContactLines(resumeText), resumeText);
  const locationParts = location.split(",").map((part) => part.trim()).filter(Boolean);
  const lastPart = locationParts[locationParts.length - 1] || "";
  const country = locationParts.length > 1 && COUNTRY_NAMES.has(lastPart.toLowerCase()) ? lastPart : "";

  // A stated total ("8+ years of experience") wins over one added up from
  // dates, which misses gaps the dates don't show and roles without dates.
  const statedYears = resumeText.match(
    /\b(\d{1,2})(?:\.\d)?\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:professional\s+|industry\s+|work\s+|relevant\s+)?experience\b/i
  )?.[1];
  const countedYears = estimateTotalExperienceYears(resumeText);
  const experienceYears = statedYears || (countedYears >= 0.5 ? String(countedYears) : "");

  const { designation, organization } = extractCurrentRole(resumeText, location);

  return sanitizeProfile({
    fullName,
    email: extractCandidateEmail(resumeText),
    phone,
    currentDesignation: designation,
    currentOrganization: organization,
    behance: linkFor(PROFILE_LINK_DOMAINS.behance),
    github: linkFor(PROFILE_LINK_DOMAINS.github),
    linkedin: linkFor(PROFILE_LINK_DOMAINS.linkedin),
    portfolio,
    otherLink,
    city: locationParts.length > 1 ? locationParts[0] : "",
    country,
    experienceYears,
  });
};

const ensureStringArray = (value) => {
  if (Array.isArray(value)) {
    return value.map((item) => ensureString(item)).filter(Boolean);
  }
  const single = ensureString(value);
  return single ? [single] : [];
};

// Extract the FULL structured resume (not just contact fields) so it can serve
// as the user's editable base resume. Grounded strictly in the resume text —
// never invents roles, degrees, skills, or languages.
const extractBaseResumeWithAI = async (resumeText = "", userId) => {
  const schema = {
    candidateName: "string",
    designation: "string",
    experienceYears: "string",
    contact: {
      email: "string",
      phone: "string",
      location: "string",
      links: [{ label: "string", url: "string" }],
    },
    summary: "string",
    skills: ["Frontend: React, TypeScript", "Tools: Git, Figma"],
    experience: [
      {
        designation: "string",
        company: "string",
        location: "string",
        duration: "string",
        responsibilities: ["string"],
      },
    ],
    projects: [{ name: "string", link: "string", responsibilities: ["string"] }],
    education: [
      {
        qualification: "string",
        institution: "string",
        location: "string",
        duration: "string",
        details: ["string"],
      },
    ],
    certifications: ["string"],
    languages: ["string"],
    additionalSections: [{ title: "string", items: ["string"] }],
  };

  const prompt = [
    "Extract the candidate's resume into structured JSON so it can be edited later.",
    "",
    "Rules:",
    "0) PRESERVE ALL CONTENT. This becomes the candidate's master resume, so capture the resume's full keyword-rich detail. Do NOT summarize, condense, paraphrase, merge, shorten, or drop anything. Keep every listed tool, technology, metric, achievement, and phrase exactly as written. Losing detail here weakens every future job match.",
    "1) Use ONLY facts explicitly present in the resume. Never invent or infer values.",
    "2) Return empty strings/arrays for absent sections. Omit nothing from the schema keys.",
    "3) candidateName is the person's name. designation is their current/most-recent job title.",
    "4) experienceYears is total professional experience as a whole-number string, or empty if unknown.",
    "5) contact.location is the candidate's own city/country, not an employer location.",
    "6) contact.links: every profile/portfolio URL in the resume, each with a short label (e.g. LinkedIn, GitHub, Portfolio). Preserve exact URLs, adding https:// only if the resume omits it.",
    "7) skills: include EVERY skill the candidate lists — never drop one to fit fewer groups. Organize them into concise 'CategoryName: item, item' strings, where CategoryName is a real, distinct category you choose (e.g. Frontend, Cloud, Tools) — never the literal word 'Category', and never repeat a category name. Use as many categories as needed to hold all skills. Do not fabricate.",
    "8) experience.responsibilities: copy EVERY bullet point verbatim — do not summarize, paraphrase, merge, shorten, or omit any. Preserve exact tools, technologies, metrics, and wording (only strip a leading dash/bullet character).",
    "9) languages: spoken/written human languages only, ONE per array item, exactly as listed. If the resume lists none, return an empty array.",
    "10) additionalSections: any resume section that is NOT summary/skills/experience/projects/education/certifications/languages (e.g. Awards, Publications, Volunteering, Interests). Use the resume's own heading as title.",
    "",
    "Return compact JSON only with this schema:",
    JSON.stringify(schema),
    "",
    "Resume text:",
    resumeText.slice(0, 16000),
  ].join("\n");

  // Stays on the large model: this becomes the master resume every later
  // tailoring starts from, so it must come out verbatim — and it runs once per
  // upload, not once per scan.
  const content = await chatCompletion({
    model: LARGE_MODEL,
    maxTokens: 4096,
    jsonMode: true,
    system:
      "You extract resume data with high precision, preserving ALL of the resume's content verbatim. Return valid compact JSON only. Never fabricate facts not present in the resume, and never condense or drop detail that is present.",
    prompt,
    userId,
    purpose: "base_resume_extract",
  });
  if (!content) {
    throw new Error("OpenAI returned empty resume extraction.");
  }

  const jsonBlock = extractFirstJsonObject(content);
  if (!jsonBlock) {
    throw new Error("OpenAI returned non-JSON resume extraction.");
  }

  return sanitizeBaseResume(JSON.parse(jsonBlock));
};

const sanitizeBaseResume = (data = {}) => {
  const contact = data.contact || {};
  const links = Array.isArray(contact.links) ? contact.links : [];
  return {
    candidateName: restoreNameSpacing(data.candidateName),
    designation: ensureString(data.designation),
    experienceYears: normalizeExperienceYears(
      data.experienceYears ?? data.experience_years
    ),
    contact: {
      email: ensureString(contact.email),
      phone: ensureString(contact.phone),
      location: ensureString(contact.location),
      links: links
        .map((link) => ({
          label: ensureString(link?.label),
          url: normalizeProfileUrl(link?.url),
        }))
        .filter((link) => link.url),
    },
    summary: ensureString(data.summary),
    skills: ensureStringArray(data.skills),
    experience: (Array.isArray(data.experience) ? data.experience : [])
      .map((entry) => ({
        designation: ensureString(entry?.designation),
        company: ensureString(entry?.company),
        location: ensureString(entry?.location),
        duration: ensureString(entry?.duration),
        responsibilities: ensureStringArray(entry?.responsibilities),
      }))
      .filter(
        (entry) =>
          entry.designation ||
          entry.company ||
          entry.responsibilities.length
      ),
    projects: (Array.isArray(data.projects) ? data.projects : [])
      .map((entry) => ({
        name: ensureString(entry?.name),
        link: normalizeProfileUrl(entry?.link),
        responsibilities: ensureStringArray(entry?.responsibilities),
      }))
      .filter((entry) => entry.name || entry.responsibilities.length),
    education: (Array.isArray(data.education) ? data.education : [])
      .map((entry) => ({
        qualification: ensureString(entry?.qualification),
        institution: ensureString(entry?.institution),
        location: ensureString(entry?.location),
        duration: ensureString(entry?.duration),
        details: ensureStringArray(entry?.details),
      }))
      .filter((entry) => entry.qualification || entry.institution),
    certifications: ensureStringArray(data.certifications),
    languages: ensureStringArray(data.languages),
    additionalSections: (Array.isArray(data.additionalSections)
      ? data.additionalSections
      : [])
      .map((section) => ({
        title: ensureString(section?.title),
        items: ensureStringArray(section?.items),
      }))
      .filter((section) => section.title && section.items.length),
  };
};

// pdf-parse's default page renderer concatenates adjacent text items with no
// separator. Many PDFs encode each word (or glyph run) as a separate item with
// no trailing space and rely on positioning for spacing, so the default output
// loses ALL spaces ("Work Experience" -> "WorkExperience"). That breaks section
// detection, name/contact parsing, and degrades the AI optimization input.
//
// This custom renderer reconstructs spacing from glyph positions: it inserts a
// space when there's a horizontal gap between items, and a newline when the
// vertical baseline changes.
function renderPageWithSpacing(pageData) {
  return pageData
    .getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false })
    .then((textContent) => {
      let text = "";
      let prevEndX = null;
      let prevY = null;
      let prevFontHeight = 10;

      for (const item of textContent.items) {
        const str = item.str;
        if (!str) continue;

        const x = item.transform[4];
        const y = item.transform[5];
        const width = typeof item.width === "number" ? item.width : 0;
        const fontHeight =
          (typeof item.height === "number" && item.height) ||
          Math.abs(item.transform[3]) ||
          prevFontHeight;

        if (prevY !== null && Math.abs(y - prevY) > fontHeight * 0.5) {
          // Baseline moved -> new line.
          if (!text.endsWith("\n")) text += "\n";
        } else if (prevEndX !== null) {
          // Same line: insert a space if there's a meaningful horizontal gap.
          // A word space is roughly 0.2-0.3x the font height; use a conservative
          // threshold and never produce double spaces.
          const gap = x - prevEndX;
          if (gap > fontHeight * 0.2 && !text.endsWith(" ") && !text.endsWith("\n")) {
            text += " ";
          }
        }

        text += str;
        prevEndX = x + width;
        prevY = y;
        prevFontHeight = fontHeight;
      }

      return text;
    });
}

// Some generators (notably ReportLab) emit a "%" comment line INSIDE the
// trailer dictionary. That is legal PDF, but the pdf.js build bundled in
// pdf-parse rejects the file with "bad XRef entry". Removing comment lines
// after the trailer keyword is safe — they sit past the xref table, so no
// object byte offset shifts. %%EOF is preserved.
const stripPdfTrailerComments = (buffer) => {
  const raw = buffer.toString("latin1");
  const trailerIndex = raw.lastIndexOf("trailer");
  if (trailerIndex === -1) return null;
  const repairedTail = raw
    .slice(trailerIndex)
    .replace(/^%(?!%EOF)[^\n]*\n/gm, "");
  const repaired = raw.slice(0, trailerIndex) + repairedTail;
  if (repaired.length === raw.length) return null;
  return Buffer.from(repaired, "latin1");
};

async function parsePdfText(buffer) {
  try {
    const data = await PdfParse(buffer, { pagerender: renderPageWithSpacing });
    return data.text || "";
  } catch {
    // Fall back to the default renderer if the position-aware pass fails.
    const data = await PdfParse(buffer);
    return data.text || "";
  }
}

async function parsePdf(buffer) {
  let text = "";
  try {
    text = await parsePdfText(buffer);
  } catch (parseError) {
    const repaired = stripPdfTrailerComments(buffer);
    if (!repaired) {
      throw new Error(
        "We couldn't read this PDF. Try re-saving or exporting it again, or upload a DOCX instead."
      );
    }
    try {
      text = await parsePdfText(repaired);
    } catch {
      console.error("PDF parse failed even after trailer repair:", parseError);
      throw new Error(
        "We couldn't read this PDF. Try re-saving or exporting it again, or upload a DOCX instead."
      );
    }
  }
  const discoveredLinks = extractPdfLinks(buffer);
  if (!discoveredLinks.length) return text;
  return `${text}\n\nProfile Links: ${discoveredLinks.join(" | ")}`;
}

async function parseDoc(buffer) {
  const doc = await extractor.extract(buffer);
  return doc.getBody();
}

async function parseDocx(buffer) {
  const { value } = await mammoth.extractRawText({ buffer });
  return value;
}

const decodePdfLiteral = (value = "") =>
  value
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\")
    .replace(/\\([0-7]{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));

const decodePdfHexString = (value = "") => {
  const cleaned = value.replace(/\s+/g, "");
  if (!cleaned || cleaned.length % 2 !== 0) return "";
  const bytes = [];
  for (let i = 0; i < cleaned.length; i += 2) {
    const byte = Number.parseInt(cleaned.slice(i, i + 2), 16);
    if (Number.isNaN(byte)) return "";
    bytes.push(byte);
  }
  return Buffer.from(bytes).toString("utf8");
};

const normalizeExtractedUrl = (value = "") => {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`;
  if (
    /^(linkedin\.com|github\.com|behance\.net|gitlab\.com|medium\.com|dribbble\.com|portfolio\.)/i.test(
      trimmed
    )
  ) {
    return `https://${trimmed}`;
  }
  return "";
};

const extractPdfLinks = (buffer) => {
  const raw = buffer.toString("latin1");
  const links = new Set();

  const literalUriRegex = /\/URI\s*\(([^)]+)\)/g;
  let literalMatch;
  while ((literalMatch = literalUriRegex.exec(raw)) !== null) {
    const decoded = decodePdfLiteral(literalMatch[1] || "");
    const normalized = normalizeExtractedUrl(decoded);
    if (normalized) links.add(normalized);
  }

  const hexUriRegex = /\/URI\s*<([0-9A-Fa-f\s]+)>/g;
  let hexMatch;
  while ((hexMatch = hexUriRegex.exec(raw)) !== null) {
    const decoded = decodePdfHexString(hexMatch[1] || "");
    const normalized = normalizeExtractedUrl(decoded);
    if (normalized) links.add(normalized);
  }

  return Array.from(links);
};

export async function POST(req) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const shouldExtractProfile = formData.get("extractProfile") === "true";
    const shouldExtractBaseResume = formData.get("extractBaseResume") === "true";

    // Plain text extraction is free and stays open, and so is reading the
    // profile fields, which is done by rule. Reading the whole resume into
    // structured fields is a model call, so it needs a signed-in caller and
    // stays under the hourly ceiling.
    let userId = null;
    if (shouldExtractBaseResume) {
      const user = await getAuthenticatedUser(req);
      if (!user) {
        return NextResponse.json(
          { success: false, message: "Please log in to upload your resume." },
          { status: 401 }
        );
      }
      userId = user.id;

      const recentExtractions = await countModelCalls(
        getSupabaseAdminClient(),
        userId,
        ["base_resume_extract"],
        60
      );
      if (recentExtractions >= HOURLY_MODEL_CALL_LIMITS.resumeExtraction) {
        return NextResponse.json(
          { success: false, message: TOO_MANY_MODEL_CALLS_MESSAGE },
          { status: 429 }
        );
      }
    }

    if (!file) {
      return NextResponse.json({
        success: false,
        message: "No file received.",
      });
    }

    const extension = file.name?.split(".").pop()?.toLowerCase();

    if (!extension || !SUPPORTED_FORMATS.includes(extension)) {
      return NextResponse.json({
        success: false,
        message: "Unsupported file type. Upload PDF, DOC or DOCX files.",
      });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let extracted = "";

    if (extension === "pdf") {
      extracted = await parsePdf(buffer);
    } else if (extension === "docx") {
      extracted = await parseDocx(buffer);
    } else {
      extracted = await parseDoc(buffer);
    }

    const cleaned = normalizeText(extracted);

    if (!cleaned) {
      return NextResponse.json({
        success: false,
        message: "We could not extract any readable text from this file.",
      });
    }

    if (shouldExtractBaseResume) {
      const baseResume = await extractBaseResumeWithAI(cleaned, userId);
      return NextResponse.json({ success: true, message: cleaned, baseResume });
    }

    if (!shouldExtractProfile) {
      return NextResponse.json({ success: true, message: cleaned });
    }

    const profile = extractProfileFromText(cleaned);

    return NextResponse.json({ success: true, message: cleaned, profile });
  } catch (error) {
    return NextResponse.json({ success: false, message: error.message });
  }
}
