// Reading who a resume belongs to and how to reach them: the name, email,
// phone, profile links and location at its head. Pure text rules, no model.
// Used by the optimizer, which copies contact details over verbatim rather
// than trusting the model with them, and by the profile upload in app/api/scan.

const ensureString = (value) => String(value || "").trim();

const normalizeText = (value = "") =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9\s.+#/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const normalizeUrlCandidate = (value = "") => {
  const cleaned = ensureString(value).replace(/[),.;]+$/g, "");
  if (!cleaned) return "";
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  if (
    /^(www\.)?(linkedin\.com|github\.com|behance\.net|gitlab\.com|medium\.com|dribbble\.com|portfolio\.|about\.me|linktr\.ee)/i.test(
      cleaned
    )
  ) {
    return `https://${cleaned.replace(/^www\./i, "www.")}`;
  }
  return "";
};

// Identity key for a URL so the same profile listed in two forms — with/without
// "www.", "http" vs "https", a trailing slash, or differing case — dedupes to a
// single entry (e.g. "www.linkedin.com/in/x" and "linkedin.com/in/x").
export const canonicalLinkKey = (url = "") =>
  ensureString(url)
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "");

export const extractExternalLinks = (text = "") => {
  const content = String(text || "");
  const links = [];
  const seen = new Set();

  const add = (raw = "") => {
    const normalized = normalizeUrlCandidate(raw);
    if (!normalized) return;
    const key = canonicalLinkKey(normalized);
    if (seen.has(key)) return;
    seen.add(key);
    links.push(normalized);
  };

  const directUrlRegex = /(?:https?:\/\/|www\.)[^\s<>()]+/gi;
  let m;
  while ((m = directUrlRegex.exec(content)) !== null) add(m[0]);

  const domainPathRegex =
    /\b(linkedin\.com\/[^\s<>()]+|github\.com\/[^\s<>()]+|behance\.net\/[^\s<>()]+|gitlab\.com\/[^\s<>()]+|medium\.com\/[^\s<>()]+|dribbble\.com\/[^\s<>()]+)\b/gi;
  let d;
  while ((d = domainPathRegex.exec(content)) !== null) add(d[0]);

  return links;
};

export const extractProfileLinksOnly = (text = "") =>
  extractExternalLinks(text)
    .filter((link) =>
      /linkedin\.com|github\.com|behance\.net|portfolio|about\.me|linktr\.ee|gitlab\.com|medium\.com/i.test(
        String(link || "")
      )
    )
    .slice(0, 6);

// A label-only line ("CONTACT", "Email:", "Get in touch") — a section heading
// or field label with no actual data on it.
export const CONTACT_LABEL_LINE_RE =
  /^(contact( (information|details|info|me))?|get in touch|reach me|e-?mail|phone|mobile|tel|address|location)\s*:?\s*$/i;

// Bullet lines are body content (experience/projects), never contact info.
export const BULLET_LINE_RE = /^[-*•·▪◦]\s/;
// Hard contact evidence: an email, URL, known profile domain, or phone number.
export const HARD_CONTACT_EVIDENCE_RE =
  /@|https?:\/\/|www\.|linkedin\.com|github\.com|behance\.net|\+\d[\d\s().-]{7,}\d/i;
// A labelled contact field ("Phone: …", "Email - …"). Bare keywords are NOT
// enough — sentences like "…web and mobile clients" must not qualify.
export const CONTACT_LABEL_INLINE_RE = /\b(?:phone|mobile|tel|e-?mail|contact)\s*[:–-]/i;

export const extractContactLines = (text = "") => {
  const lines = String(text || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const seen = new Set();
  const output = [];

  for (const line of lines.slice(0, 20)) {
    if (CONTACT_LABEL_LINE_RE.test(line) || BULLET_LINE_RE.test(line)) continue;
    if (HARD_CONTACT_EVIDENCE_RE.test(line) || CONTACT_LABEL_INLINE_RE.test(line)) {
      const key = normalizeText(line);
      if (!seen.has(key)) {
        seen.add(key);
        output.push(line);
      }
    }
  }

  return output.slice(0, 4);
};

// Resume headers often put the job title on the same line as the name
// ("Priya Deshpande | Full Stack Developer (MERN)"). Cut at the separator, and
// as a fallback (separators can be lost in PDF text extraction) trim a
// trailing job-title phrase recognized by its occupational keyword.
export const NAME_SEGMENT_SPLIT_RE = /\s*(?:\||·|•|—|–|,|\/|\t| {3,}| - )\s*/;
export const TRAILING_TITLE_RE =
  /\s+(?:senior|junior|lead|principal|staff|full[ -]?stack|front[ -]?end|back[ -]?end|software|web|mobile|devops|cloud|engineer|developer|manager|analyst|designer|consultant|architect|scientist|specialist)\b[\s\S]*$/i;

// Section headers that two-column PDFs often emit BEFORE the candidate's name
// (the sidebar is extracted first, so the text can start with "CONTACT").
export const NAME_SECTION_HEADER_RE =
  /^(contact(?:\s+(?:information|details|info|me))?|get in touch|summary|professional summary|profile|about(?:\s+me)?|objective|career objective|skills?|technical skills|core competencies|education|experience|work experience|professional experience|employment(?:\s+history)?|projects?|certifications?|licenses?|languages?|interests?|hobbies|references?|achievements?|awards?|publications?|volunteering|links?|portfolio|curriculum vitae|resume|cv)\s*:?\s*$/i;

// "Ithaca, NY" — a City, ST location line, not a name.
export const LOCATION_LINE_RE = /,\s*[A-Z]{2}\.?$/;

// Letter-spaced name headers ("D E E   N I T A O") — collapse single spaces
// inside words, keeping 2+ space runs as word boundaries ("DEE NITAO").
export const collapseLetterSpacing = (line = "") => {
  const tokens = line.trim().split(" ").filter(Boolean);
  const singles = tokens.filter((t) => t.length === 1).length;
  if (tokens.length < 4 || singles < tokens.length * 0.7) return line;
  return line
    .trim()
    .split(/\s{2,}/)
    .map((word) => word.replace(/ /g, ""))
    .join(" ");
};

export const cleanNameLine = (line = "") => {
  const collapsed = collapseLetterSpacing(line);
  const nameSegment = collapsed.split(NAME_SEGMENT_SPLIT_RE).filter(Boolean)[0] || collapsed;
  let name = nameSegment.replace(/[^a-zA-Z.\s-]/g, "").trim();
  // Restore word boundaries when the name header was extracted glued together
  // (e.g. "AleenaMariamBenny" from a tightly-kerned PDF heading).
  if (name && !/\s/.test(name) && /[a-z][A-Z]/.test(name)) {
    name = name.replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  }
  name = name.replace(TRAILING_TITLE_RE, "").trim() || name;
  return name;
};

// A lone occupational word ("Developer", "Manager") — the headline title, not
// part of a stacked name.
export const SINGLE_TITLE_WORD_RE =
  /^(senior|junior|lead|principal|staff|freelance|software|web|mobile|devops|cloud|engineer|developer|manager|analyst|designer|consultant|architect|scientist|specialist|director|coordinator|intern|marketer|accountant|nurse|teacher|lawyer)$/i;

export const isPlausibleNameLine = (line = "") => {
  if (NAME_SECTION_HEADER_RE.test(line)) return false;
  if (/[@\d]|https?:\/\/|www\./i.test(line)) return false;
  if (LOCATION_LINE_RE.test(line)) return false;
  const cleaned = cleanNameLine(line);
  if (cleaned.length < 2 || cleaned.length > 60) return false;
  const words = cleaned.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= 5;
};

export const extractCandidateName = (resume = "") => {
  const lines = resume
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return "";

  // Usual case: the resume starts with the candidate's name.
  if (isPlausibleNameLine(lines[0])) {
    let name = cleanNameLine(lines[0]);
    // Stacked name headers put each name word on its own line ("PRIYA" /
    // "NAIR"). Absorb following single-word name-like lines; when the resume
    // has an email, each absorbed word must appear in its local part.
    if (name && !name.includes(" ")) {
      const emailLocal = extractCandidateEmail(resume).split("@")[0].toLowerCase();
      for (let i = 1; i < Math.min(lines.length, 4); i += 1) {
        const line = lines[i];
        if (!/^[A-Za-z][A-Za-z.'-]*$/.test(line)) break;
        if (NAME_SECTION_HEADER_RE.test(line) || SINGLE_TITLE_WORD_RE.test(line)) break;
        const word = line.toLowerCase().replace(/[^a-z]/g, "");
        if (emailLocal && word.length >= 3 && !emailLocal.includes(word)) break;
        name = `${name} ${line}`;
        if (name.split(" ").length >= 4) break;
      }
    }
    return name;
  }

  // Two-column/sidebar PDFs emit the sidebar first ("CONTACT", email, phone…)
  // and the name header can land anywhere — often at the very end of the text.
  // Resume emails are almost always derived from the name, so anchor on a
  // name-like line that shares a token with the email local part.
  const email = extractCandidateEmail(resume);
  const emailTokens = email
    .split("@")[0]
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((token) => token.length >= 3);
  if (emailTokens.length) {
    for (const line of lines) {
      if (!isPlausibleNameLine(line)) continue;
      const lower = line.toLowerCase();
      if (emailTokens.some((token) => lower.includes(token))) {
        return cleanNameLine(line);
      }
    }
  }

  // Otherwise take the first plausible multi-word line near the top.
  for (const line of lines.slice(0, 12)) {
    if (isPlausibleNameLine(line) && cleanNameLine(line).includes(" ")) {
      return cleanNameLine(line);
    }
  }

  return cleanNameLine(lines[0]);
};

export const extractCandidateEmail = (resume = "") => {
  const m = String(resume || "").match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return m ? m[0].trim() : "";
};

export const extractCandidatePhone = (resume = "") => {
  const m = String(resume || "").match(/(?:\+?\d[\d\s().-]{7,}\d)/);
  return m ? m[0].replace(/\s+/g, " ").trim() : "";
};

// Shaped like "City, Region" — alpha words split by one or two commas. Kept
// strict so skill lists ("PHP, Laravel, MySQL, REST APIs") don't slip in.
export const LOCATION_SHAPE_RE = /^[A-Za-z][A-Za-z .'()-]*,\s*[A-Za-z][A-Za-z .'()-]*(,\s*[A-Za-z][A-Za-z .'()-]*)?$/;
export const TITLE_WORD_RE =
  /\b(engineer|developer|manager|coordinator|teacher|analyst|specialist|assistant|consultant|intern|lead|officer|executive|designer|architect|scientist)\b/i;

export const isPlausibleContactLine = (l) => {
  if (!l || /@/.test(l)) return false;
  if (CONTACT_LABEL_LINE_RE.test(l)) return false; // bare heading like "CONTACT"
  if (BULLET_LINE_RE.test(l) || l.length > 60) return false; // body bullet / sentence
  if (/https?:\/\/|www\.|linkedin|github|behance|gitlab|medium|dribbble/i.test(l)) {
    return false;
  }
  const digitCount = (l.match(/\d/g) || []).length;
  if (digitCount >= 7) return false; // looks like a phone number
  return /[a-zA-Z]/.test(l);
};

// Pick the location line out of the raw contact lines (not an email, link, or
// phone number). Falls back to scanning the resume head for a "City, Region"
// line sitting next to the email/phone — many resumes list the location bare,
// so it never qualifies as a contact line by keyword.
// A conversational/greeting line ("Hi, I'm Jake") — comma-shaped like a
// location but never one.
export const GREETING_LINE_RE = /^(hi|hello|hey|greetings)\b|\bI['’]?m\b|\bI am\b/i;

export const extractContactLocation = (contactLines = [], resumeText = "") => {
  const candidate = (contactLines || []).find((line) =>
    isPlausibleContactLine(ensureString(line))
  );
  if (candidate) return ensureString(candidate);

  const lines = String(resumeText || "")
    .split("\n")
    .map((line) => line.trim())
    .slice(0, 20);
  const anchorIndexes = lines
    .map((line, index) =>
      /@|\+?\d[\d\s().-]{7,}\d/.test(line) ? index : -1
    )
    .filter((index) => index >= 0);

  // Single-row contact headers pack everything together
  // ("email | +1 … | Denver, CO | site.me | linkedin.com/…"). Strip the hard
  // contact tokens from the anchor line itself and look for a "City, Region"
  // fragment in what remains. Runs FIRST: a fragment from the contact row
  // itself is far more reliable than a shape-matched neighboring line.
  for (const anchor of anchorIndexes) {
    const stripped = lines[anchor]
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ")
      .replace(/(?:https?:\/\/|www\.)\S+/gi, " ")
      .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?/gi, " ") // bare domains/links
      .replace(/\+?\d[\d\s().-]{7,}\d/g, " ");
    const fragment = stripped.match(
      /[A-Z][A-Za-z.'-]*(?: [A-Z][A-Za-z.'-]*)*,\s*[A-Z][A-Za-z.'-]*(?: [A-Z][A-Za-z.'-]*)*/
    );
    if (
      fragment &&
      fragment[0].length <= 60 &&
      !TITLE_WORD_RE.test(fragment[0]) &&
      !GREETING_LINE_RE.test(fragment[0])
    ) {
      return ensureString(fragment[0]);
    }
  }

  // Fallback: a bare "City, Region" line sitting next to the email/phone.
  const fallback = lines.find((line, index) => {
    if (!anchorIndexes.some((anchor) => Math.abs(anchor - index) <= 2)) return false;
    if (line.length > 60 || TITLE_WORD_RE.test(line)) return false;
    if (GREETING_LINE_RE.test(line)) return false;
    return LOCATION_SHAPE_RE.test(line) && isPlausibleContactLine(line);
  });
  return fallback ? ensureString(fallback) : "";
};
