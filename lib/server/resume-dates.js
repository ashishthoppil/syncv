// Dates in a resume's work history, and the total experience they add up to.
// Pure text rules, no model. Used by the analyzer to score experience against
// what a job asks for, and by the profile upload in app/api/scan.

export const MONTH_MAP = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

export const MONTH_TOKEN_PATTERN =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
export const PRESENT_TOKEN_PATTERN = "present|current|ongoing|now|to\\s+date|date|till\\s+date";
export const RANGE_SEPARATOR_PATTERN = "\\s*(?:[-–—]|to|until|through)\\s*";

export const EXPERIENCE_HEADER_PATTERN =
  /^\s*(experience|work\s+experience|professional\s+experience|employment\s+history|work\s+history|professional\s+background|career\s+history|relevant\s+experience)\s*:?\s*$/i;
export const KNOWN_SECTION_HEADER_PATTERN =
  /^\s*(summary|professional\s+summary|career\s+summary|profile|professional\s+profile|about(\s+me)?|objective|career\s+objective|skills|technical\s+skills|professional\s+skills|core\s+skills|key\s+skills|design\s+skills|core\s+competencies|competencies|skill\s+set|technologies|tech\s+stack|technical\s+expertise|areas\s+of\s+expertise|expertise|tools?|toolbox|toolkit|software|proficiencies|capabilities|strengths|experience|work\s+experience|professional\s+experience|employment\s+history|work\s+history|professional\s+background|career\s+history|relevant\s+experience|work(\s+information)?|employment|internships?|projects?|personal\s+projects?|key\s+projects?|notable\s+projects?|selected\s+projects?|academic\s+projects?|portfolio\s+projects?|education(\s*&\s*training)?|academic\s+background|academic\s+qualifications?|qualifications?|educational\s+background|studies|academics|academic\s+history|training|certifications?|licenses?|awards?|honors?|recognition|publications?|languages?|language\s+competencies|interests|hobbies|volunteer(?:\s+experience)?|references|selected\s+clients|exhibitions?(\s*&\s*teaching)?|contact(\s+details)?)\s*:?\s*$/i;
export const EDUCATION_CONTEXT_PATTERN =
  /\b(education|college|university|school|bachelor|master|phd|degree)\b/i;

export const toMonthIndex = (month = "jan") => {
  const normalized = String(month || "").toLowerCase().trim();
  if (!normalized) return 0;
  if (normalized in MONTH_MAP) return MONTH_MAP[normalized];
  const short = normalized.slice(0, 3);
  return MONTH_MAP[short] ?? 0;
};
export const toMonthNumber = (year, monthIndex) => year * 12 + monthIndex;
export const isPresentToken = (value = "") => {
  const normalized = String(value || "").toLowerCase().trim();
  return /^(present|current|ongoing|now|to\s+date|date|till\s+date)$/i.test(normalized);
};

export const extractSectionText = (resumeText = "", sectionHeaderPattern = /^$/) => {
  const lines = String(resumeText || "").split("\n");
  const startIndex = lines.findIndex((line) => sectionHeaderPattern.test(line));
  if (startIndex < 0) {
    return {
      found: false,
      text: String(resumeText || ""),
    };
  }

  const collected = [];
  for (let index = startIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (KNOWN_SECTION_HEADER_PATTERN.test(line)) break;
    collected.push(line);
  }
  const text = collected.join("\n").trim();
  return {
    found: true,
    text: text || String(resumeText || ""),
  };
};

export const extractExperienceSectionText = (resumeText = "") => {
  return extractSectionText(resumeText, EXPERIENCE_HEADER_PATTERN);
};

export const hasEducationContextNearby = (text = "", matchIndex = 0) => {
  const start = Math.max(0, matchIndex - 140);
  const end = Math.min(text.length, matchIndex + 140);
  return EDUCATION_CONTEXT_PATTERN.test(text.slice(start, end));
};

export const parseDurationRanges = (resumeText = "") => {
  const { text: experienceText, found: hasExperienceSection } =
    extractExperienceSectionText(resumeText);
  const ranges = [];
  const pushRange = (startYear, startMonth, endYear, endMonth) => {
    if (!startYear || !endYear) return;
    const start = toMonthNumber(startYear, startMonth ?? 0);
    const end = toMonthNumber(endYear, endMonth ?? 11);
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) return;
    ranges.push([start, end]);
  };

  const monthRangeRegex = new RegExp(
    `\\b(${MONTH_TOKEN_PATTERN})[\\s,]+(\\d{4})${RANGE_SEPARATOR_PATTERN}(${PRESENT_TOKEN_PATTERN}|(${MONTH_TOKEN_PATTERN})[\\s,]+(\\d{4}))\\b`,
    "gi"
  );
  let m;
  while ((m = monthRangeRegex.exec(experienceText)) !== null) {
    const startMonth = toMonthIndex(m[1]);
    const startYear = Number(m[2]);
    if (isPresentToken(m[3])) {
      const now = new Date();
      pushRange(startYear, startMonth, now.getUTCFullYear(), now.getUTCMonth());
    } else {
      const endMonth = toMonthIndex(m[4]);
      const endYear = Number(m[5]);
      pushRange(startYear, startMonth, endYear, endMonth);
    }
  }

  const numericMonthRangeRegex = new RegExp(
    `\\b(0?[1-9]|1[0-2])[/-](19\\d{2}|20\\d{2})${RANGE_SEPARATOR_PATTERN}(${PRESENT_TOKEN_PATTERN}|(0?[1-9]|1[0-2])[/-](19\\d{2}|20\\d{2}))\\b`,
    "gi"
  );
  let nm;
  while ((nm = numericMonthRangeRegex.exec(experienceText)) !== null) {
    if (!hasExperienceSection && hasEducationContextNearby(experienceText, nm.index)) continue;

    const startMonth = Number(nm[1]) - 1;
    const startYear = Number(nm[2]);
    if (isPresentToken(nm[3])) {
      const now = new Date();
      pushRange(startYear, startMonth, now.getUTCFullYear(), now.getUTCMonth());
    } else {
      const endMonth = Number(nm[4]) - 1;
      const endYear = Number(nm[5]);
      pushRange(startYear, startMonth, endYear, endMonth);
    }
  }

  const yearRangeRegex = new RegExp(
    `\\b(19\\d{2}|20\\d{2})${RANGE_SEPARATOR_PATTERN}(${PRESENT_TOKEN_PATTERN}|19\\d{2}|20\\d{2})\\b`,
    "gi"
  );
  let y;
  while ((y = yearRangeRegex.exec(experienceText)) !== null) {
    const charBeforeMatch = experienceText[Math.max(0, y.index - 1)];
    if (charBeforeMatch === "/" || charBeforeMatch === "-") continue;
    if (!hasExperienceSection && hasEducationContextNearby(experienceText, y.index)) continue;

    const startYear = Number(y[1]);
    if (isPresentToken(y[2])) {
      const now = new Date();
      pushRange(startYear, 0, now.getUTCFullYear(), now.getUTCMonth());
    } else {
      pushRange(startYear, 0, Number(y[2]), 11);
    }
  }

  return ranges;
};

export const mergeRanges = (ranges = []) => {
  if (!ranges.length) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const merged = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const [start, end] = sorted[i];
    const last = merged[merged.length - 1];
    if (start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
};

export const estimateTotalExperienceYears = (resumeText = "") => {
  const mergedRanges = mergeRanges(parseDurationRanges(resumeText));
  const totalMonths = mergedRanges.reduce((sum, [start, end]) => sum + (end - start + 1), 0);
  return Number((totalMonths / 12).toFixed(1));
};
