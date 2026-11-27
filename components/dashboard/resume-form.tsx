"use client";

// Shared resume-form building blocks. These controlled section cards and the
// draft <-> ResumeData converters are reused by:
//   - the onboarding wizard (one card per step)
//   - the Base Resume editor (all cards at once)
//   - Create CV from scratch (kept internally)
// Keeping the inputs here means the three surfaces never drift apart.

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { toast } from "react-toastify";
import {
  ArrowDown,
  ArrowUp,
  Award,
  Briefcase,
  Camera,
  ChevronDown,
  Dribbble,
  FileText,
  FolderGit2,
  Github,
  Globe,
  GraduationCap,
  Languages as LanguagesIcon,
  Link as LinkIcon,
  Linkedin,
  Loader2,
  Palette,
  Plus,
  Sparkles,
  Trash2,
  User,
  Wand2,
  Wrench,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  ResumeData,
  ResumePersonalDetails,
} from "@/components/resume-templates/render";
import type { ResumePersonalField } from "@/components/resume-templates/types";
import {
  AssistButtons,
  SUMMARY_KEY,
  assistKey,
  readAssistField,
  useAssist,
  writeAssistField,
  type Assist,
} from "@/components/dashboard/cv-assist";
import { authedFetch } from "@/lib/authed-fetch";
import {
  RESUME_PHOTO_ACCEPT,
  loadLegacyProfilePhotoPath,
  uploadResumePhoto,
  useResumePhotoUrl,
} from "@/lib/resume-photo";
import { DurationPicker } from "@/components/dashboard/duration-picker";

// ---- Types -----------------------------------------------------------------

export type ExperienceDraft = {
  designation: string;
  company: string;
  location: string;
  duration: string;
  text: string;
};
export type EducationDraft = {
  qualification: string;
  institution: string;
  location: string;
  duration: string;
  details: string;
};
export type CertificationDraft = { title: string; link: string };
export type ProjectDraft = { name: string; link: string; text: string };
export type SkillCategory = { category: string; items: string[] };
export type AdditionalSectionDraft = { title: string; text: string };
export type LinkKey =
  | "linkedin"
  | "portfolio"
  | "dribbble"
  | "behance"
  | "github"
  | "other";

export type BaseResumeDraft = {
  candidateName: string;
  designation: string;
  experienceYears: string;
  email: string;
  phone: string;
  location: string;
  links: Record<LinkKey, string>;
  skillCategories: SkillCategory[];
  summary: string;
  experiences: ExperienceDraft[];
  projects: ProjectDraft[];
  educations: EducationDraft[];
  certifications: CertificationDraft[];
  languages: string[];
  additionalSections: AdditionalSectionDraft[];
  // Optional, and absent on resumes saved before it existed. Each template
  // shows only the fields its regional convention expects.
  personal?: ResumePersonalDetails;
  // Storage path of the resume photo in the profile-photos bucket. Undefined
  // on resumes saved before photos lived here; "" once explicitly removed.
  photo?: string;
};

export const LINK_FIELDS: {
  key: LinkKey;
  label: string;
  placeholder: string;
  Icon: typeof Linkedin;
}[] = [
  { key: "linkedin", label: "LinkedIn", placeholder: "linkedin.com/in/you", Icon: Linkedin },
  { key: "portfolio", label: "Portfolio", placeholder: "yoursite.com", Icon: Globe },
  { key: "dribbble", label: "Dribbble", placeholder: "dribbble.com/you", Icon: Dribbble },
  { key: "behance", label: "Behance", placeholder: "behance.net/you", Icon: Palette },
  { key: "github", label: "Git", placeholder: "github.com/you", Icon: Github },
  { key: "other", label: "Other website", placeholder: "https://…", Icon: LinkIcon },
];

export const PERSONAL_DETAIL_FIELDS: {
  key: ResumePersonalField;
  label: string;
  placeholder: string;
}[] = [
  { key: "nationality", label: "Nationality", placeholder: "Indian" },
  { key: "dateOfBirth", label: "Date of birth", placeholder: "14/03/1992" },
  {
    key: "workAuthorization",
    label: "Visa / work rights",
    placeholder: "Residence visa (transferable)",
  },
  { key: "drivingLicence", label: "Driving licence", placeholder: "UAE, light vehicle" },
  { key: "maritalStatus", label: "Marital status", placeholder: "Married" },
  { key: "gender", label: "Gender", placeholder: "Female" },
];

// ---- Factories -------------------------------------------------------------

export const emptyExperience = (): ExperienceDraft => ({
  designation: "",
  company: "",
  location: "",
  duration: "",
  text: "",
});
export const emptyEducation = (): EducationDraft => ({
  qualification: "",
  institution: "",
  location: "",
  duration: "",
  details: "",
});
export const emptyProject = (): ProjectDraft => ({ name: "", link: "", text: "" });
export const emptyAdditionalSection = (): AdditionalSectionDraft => ({
  title: "",
  text: "",
});

export const emptyBaseResumeDraft = (): BaseResumeDraft => ({
  candidateName: "",
  designation: "",
  experienceYears: "",
  email: "",
  phone: "",
  location: "",
  links: {
    linkedin: "",
    portfolio: "",
    dribbble: "",
    behance: "",
    github: "",
    other: "",
  },
  skillCategories: [],
  summary: "",
  experiences: [emptyExperience()],
  projects: [emptyProject()],
  educations: [emptyEducation()],
  certifications: [{ title: "", link: "" }],
  languages: [""],
  additionalSections: [],
});

// ---- Shared style + helpers ------------------------------------------------

// Labels in sentence case, fields large and rounded with the brand colour on
// focus. Shared by the step-by-step editor, the Resumes editor and Help.
export const labelClass = "block text-[13px] font-medium text-slate-700";
// Taller on phones (py-2.5, about 44px) so every field is a comfortable tap.
export const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow] placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 md:py-2";

/** One repeating entry in a section: a role, a qualification, a project. */
export const entryClass = "rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 sm:p-5";

export const removeButtonClass =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200 md:h-8 md:w-8";

export const splitLines = (value: string) =>
  value
    .split("\n")
    .map((line) => line.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);

const joinLines = (values: string[] = []) => values.join("\n");

/**
 * How SectionCard draws itself: "card", a framed card with its own heading
 * (the default), or "bare", just its contents, inside a panel that already
 * says which section it is: the step-by-step editor's step, the Resumes
 * editor's tab. Bare saves a box inside a box.
 */
export const SectionCardLayout = createContext<"card" | "bare">("card");

// SectionCard is module-scope so it keeps a stable identity across renders —
// otherwise every keystroke would remount the inputs and steal focus.
export const SectionCard = ({
  icon: Icon,
  title,
  action,
  children,
}: {
  icon: typeof User;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) => {
  const layout = useContext(SectionCardLayout);
  if (layout === "bare") {
    return (
      <div>
        {action ? <div className="mb-4 flex justify-end">{action}</div> : null}
        {children}
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-20px_rgba(15,23,42,0.22)] sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <Icon className="h-[18px] w-[18px]" />
          </span>
          <h3 className="text-[15px] font-semibold tracking-tight text-slate-900">{title}</h3>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
};

/** The heading row of one entry: its number, what it is, and Remove. */
export const EntryHeader = ({
  number,
  title,
  subtitle,
  removeLabel,
  onRemove,
}: {
  number: number;
  title: string;
  subtitle?: string;
  removeLabel: string;
  onRemove?: () => void;
}) => (
  <div className="flex items-center justify-between gap-3">
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold tabular-nums text-white">
        {number}
      </span>
      <span className="truncate text-sm font-semibold text-slate-900">{title}</span>
      {subtitle ? (
        <span className="hidden min-w-0 truncate text-sm text-slate-500 sm:inline">{subtitle}</span>
      ) : null}
    </div>
    {onRemove ? (
      <button type="button" aria-label={removeLabel} className={removeButtonClass} onClick={onRemove}>
        <Trash2 className="h-4 w-4" />
      </button>
    ) : null}
  </div>
);

/** Below a section's entries: a dashed, full-width "+ Add …". */
export const AddEntryButton = ({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) => (
  <button
    type="button"
    onClick={onClick}
    className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 px-4 py-3 text-sm font-medium text-slate-600 transition-colors hover:border-brand/40 hover:bg-brand/[0.03] hover:text-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/10"
  >
    <Plus className="h-4 w-4" />
    {label}
  </button>
);

const callAssist = async (payload: Record<string, unknown>) => {
  const response = await authedFetch("/api/cv-assist", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return response.json();
};

// Called by whoever owns the draft (the wizard, the Base Resume editor) and
// passed to SummaryCard / ExperienceCard / ProjectsCard, so a spent Rephrase or
// Generate button stays spent while its card is unmounted.
export const useBaseResumeAssist = (
  draft: BaseResumeDraft,
  setDraft: Dispatch<SetStateAction<BaseResumeDraft>>
) => {
  const draftRef = useRef(draft);
  draftRef.current = draft;
  return useAssist({
    read: (key) => readAssistField(draftRef.current, key),
    write: (key, text) => setDraft((current) => writeAssistField(current, key, text)),
  });
};

// ---- Converters ------------------------------------------------------------

// Draft -> ResumeData (the shape the templates render from).
export const draftToResumeData = (draft: BaseResumeDraft): ResumeData => ({
  contact: {
    email: draft.email.trim(),
    phone: draft.phone.trim(),
    location: draft.location.trim(),
    links: LINK_FIELDS.map((field) => draft.links[field.key].trim())
      .filter(Boolean)
      .map((url) => ({ url })),
  },
  summary: draft.summary.trim(),
  skills: draft.skillCategories
    .filter((category) => category.items.length)
    .map((category) => `${category.category}: ${category.items.join(", ")}`),
  experience: draft.experiences
    .filter(
      (entry) =>
        entry.company.trim() ||
        entry.designation.trim() ||
        splitLines(entry.text).length
    )
    .map((entry) => ({
      designation: entry.designation.trim(),
      company: entry.company.trim(),
      location: entry.location.trim(),
      duration: entry.duration.trim(),
      responsibilities: splitLines(entry.text),
    })),
  projects: draft.projects
    .filter((entry) => entry.name.trim() || splitLines(entry.text).length)
    .map((entry) => ({
      name: entry.name.trim(),
      meta: "",
      link: entry.link.trim(),
      responsibilities: splitLines(entry.text),
    })),
  education: draft.educations
    .filter(
      (entry) =>
        entry.qualification.trim() ||
        entry.institution.trim() ||
        splitLines(entry.details).length
    )
    .map((entry) => ({
      qualification: entry.qualification.trim(),
      institution: entry.institution.trim(),
      location: entry.location.trim(),
      duration: entry.duration.trim(),
      details: splitLines(entry.details),
    })),
  certifications: draft.certifications
    .filter((cert) => cert.title.trim())
    .map((cert) =>
      cert.link.trim()
        ? `${cert.title.trim()} — ${cert.link.trim()}`
        : cert.title.trim()
    ),
  languages: draft.languages.map((language) => language.trim()).filter(Boolean),
  personal: draft.personal,
  additionalSections: draft.additionalSections
    .filter((section) => section.title.trim() && splitLines(section.text).length)
    .map((section) => ({
      title: section.title.trim(),
      items: splitLines(section.text),
    })),
});

// A structured base resume returned by the extraction endpoint, or persisted.
export type ExtractedBaseResume = {
  candidateName?: string;
  designation?: string;
  experienceYears?: string | number;
  contact?: {
    email?: string;
    phone?: string;
    location?: string;
    links?: { label?: string; url?: string }[];
  };
  links?: Partial<Record<LinkKey, string>>;
  summary?: string;
  skills?: string[];
  experience?: {
    designation?: string;
    company?: string;
    location?: string;
    duration?: string;
    responsibilities?: string[];
  }[];
  projects?: { name?: string; link?: string; responsibilities?: string[] }[];
  education?: {
    qualification?: string;
    institution?: string;
    location?: string;
    duration?: string;
    details?: string[];
  }[];
  certifications?: string[];
  languages?: string[];
  additionalSections?: { title?: string; items?: string[] }[];
};

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

// A comparable score for the END of a role's duration, so experiences can be
// ordered latest-first. "Present"/"Current" ranks highest; unparseable dates
// rank lowest (pushed to the bottom). Score = year*12 + month.
const experienceEndScore = (duration = ""): number => {
  const value = duration.toLowerCase();
  // The end is whatever follows the range separator (fall back to the whole string).
  const parts = value.split(/[-–—]|\bto\b/);
  const end = (parts[parts.length - 1] || value).trim();

  // Finite sentinels (not Infinity) so ties like two "Present" roles subtract
  // to 0 rather than NaN and fall back to stable index order.
  if (/present|current|now|ongoing|to date|till date/.test(end)) {
    return 9e15;
  }

  const monthName = end.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/);
  const numericMonthYear = end.match(/(\d{1,2})[/.\-](\d{4})/); // MM/YYYY
  const yearOnly = end.match(/(19|20)\d{2}/);

  const year = numericMonthYear
    ? Number(numericMonthYear[2])
    : yearOnly
    ? Number(yearOnly[0])
    : null;
  if (year === null) return -9e15;

  const month = numericMonthYear
    ? Number(numericMonthYear[1])
    : monthName
    ? MONTHS[monthName[1]]
    : 12; // year-only → treat as end of that year

  return year * 12 + month;
};

// Latest role first, oldest last. Stable for ties / unparseable durations, so
// the original relative order is preserved where dates can't disambiguate.
export const sortExperiencesLatestFirst = <T extends { duration: string }>(
  experiences: T[]
): T[] =>
  experiences
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      const diff = experienceEndScore(b.entry.duration) - experienceEndScore(a.entry.duration);
      return diff !== 0 ? diff : a.index - b.index;
    })
    .map(({ entry }) => entry);

const linkKeyForUrl = (url: string): LinkKey => {
  const value = url.toLowerCase();
  if (value.includes("linkedin.com")) return "linkedin";
  if (value.includes("dribbble.com")) return "dribbble";
  if (value.includes("behance.net")) return "behance";
  if (value.includes("github.com") || value.includes("gitlab.com")) return "github";
  return "other";
};

// Placeholder/generic names the model sometimes emits instead of a real
// category (most often by echoing the schema's "Category: ..." example). These
// must never become a visible heading — bucket their items under "Skills".
const GENERIC_CATEGORY_NAMES = new Set([
  "category",
  "categories",
  "categoryname",
  "skill",
  "skills",
  "item",
  "items",
  "other",
  "others",
  "misc",
  "miscellaneous",
]);

const parseSkillCategory = (raw: string): SkillCategory => {
  const [head, ...rest] = raw.split(":");
  if (rest.length) {
    const name = head.trim();
    const isGeneric = GENERIC_CATEGORY_NAMES.has(name.toLowerCase());
    return {
      category: isGeneric || !name ? "Skills" : name,
      items: rest
        .join(":")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    };
  }
  return { category: "Skills", items: [raw.trim()].filter(Boolean) };
};

// Fold categories that share a name (case-insensitive) into one, de-duping
// items — otherwise the editor renders duplicate headings and, before keys were
// made unique, crashed with a duplicate-key error.
const mergeSkillCategories = (categories: SkillCategory[]): SkillCategory[] => {
  const byName = new Map<string, SkillCategory>();
  categories.forEach((category) => {
    const key = category.category.trim().toLowerCase();
    const existing = byName.get(key);
    if (existing) {
      category.items.forEach((item) => {
        if (!existing.items.some((i) => i.toLowerCase() === item.toLowerCase())) {
          existing.items.push(item);
        }
      });
    } else {
      byName.set(key, { category: category.category, items: [...category.items] });
    }
  });
  return Array.from(byName.values());
};

const splitCertification = (raw: string): CertificationDraft => {
  const match = raw.match(/^(.*?)(?:\s+[—-]\s+)(https?:\/\/\S+)$/);
  if (match) return { title: match[1].trim(), link: match[2].trim() };
  return { title: raw.trim(), link: "" };
};

// Extraction/persisted structured resume -> editable draft.
export const extractedToDraft = (source: ExtractedBaseResume): BaseResumeDraft => {
  const draft = emptyBaseResumeDraft();
  draft.candidateName = (source.candidateName || "").trim();
  draft.designation = (source.designation || "").trim();
  draft.experienceYears =
    source.experienceYears !== undefined && source.experienceYears !== null
      ? String(source.experienceYears)
      : "";
  draft.email = (source.contact?.email || "").trim();
  draft.phone = (source.contact?.phone || "").trim();
  draft.location = (source.contact?.location || "").trim();

  // Links can arrive either pre-keyed or as a flat contact.links array.
  if (source.links) {
    (Object.keys(draft.links) as LinkKey[]).forEach((key) => {
      draft.links[key] = (source.links?.[key] || "").trim();
    });
  }
  (source.contact?.links || []).forEach((link) => {
    const url = (link?.url || "").trim();
    if (!url) return;
    const key = linkKeyForUrl(url);
    if (!draft.links[key]) draft.links[key] = url;
    else if (!draft.links.other) draft.links.other = url;
  });

  draft.summary = (source.summary || "").trim();

  const skills = mergeSkillCategories(
    (source.skills || []).map(parseSkillCategory).filter((c) => c.items.length)
  );
  if (skills.length) draft.skillCategories = skills;

  const experiences = (source.experience || []).map((entry) => ({
    designation: (entry.designation || "").trim(),
    company: (entry.company || "").trim(),
    location: (entry.location || "").trim(),
    duration: (entry.duration || "").trim(),
    text: joinLines(entry.responsibilities || []),
  }));
  draft.experiences = experiences.length
    ? sortExperiencesLatestFirst(experiences)
    : [emptyExperience()];

  const projects = (source.projects || []).map((entry) => ({
    name: (entry.name || "").trim(),
    link: (entry.link || "").trim(),
    text: joinLines(entry.responsibilities || []),
  }));
  draft.projects = projects.length ? projects : [emptyProject()];

  const educations = (source.education || []).map((entry) => ({
    qualification: (entry.qualification || "").trim(),
    institution: (entry.institution || "").trim(),
    location: (entry.location || "").trim(),
    duration: (entry.duration || "").trim(),
    details: joinLines(entry.details || []),
  }));
  draft.educations = educations.length ? educations : [emptyEducation()];

  const certifications = (source.certifications || []).map(splitCertification);
  draft.certifications = certifications.length ? certifications : [{ title: "", link: "" }];

  const languages = (source.languages || []).map((l) => (l || "").trim()).filter(Boolean);
  draft.languages = languages.length ? languages : [""];

  draft.additionalSections = (source.additionalSections || [])
    .filter((section) => (section.title || "").trim())
    .map((section) => ({
      title: (section.title || "").trim(),
      text: joinLines(section.items || []),
    }));

  return draft;
};

// Draft -> plain resume text, used by the scan/analyze/tailor pipeline which
// consumes resumes as text and keys off uppercase section headers.
export const serializeResumeText = (draft: BaseResumeDraft): string => {
  const lines: string[] = [];
  const name = draft.candidateName.trim();
  if (name) lines.push(name);
  if (draft.designation.trim()) lines.push(draft.designation.trim());

  const contactBits = [draft.email, draft.phone, draft.location]
    .map((v) => v.trim())
    .filter(Boolean);
  if (contactBits.length) lines.push(contactBits.join(" | "));
  LINK_FIELDS.forEach((field) => {
    const url = draft.links[field.key].trim();
    if (url) lines.push(`${field.label}: ${url}`);
  });

  const data = draftToResumeData(draft);

  if (data.summary) {
    lines.push("", "SUMMARY", data.summary);
  }
  if (data.skills?.length) {
    lines.push("", "SKILLS", ...data.skills);
  }
  if (data.experience?.length) {
    lines.push("", "EXPERIENCE");
    data.experience.forEach((entry) => {
      const title = (entry.designation || "").trim();
      const company = (entry.company || "").trim();
      // "Designation at Company" on its own line keeps the two fields
      // unambiguous; location + duration go on the following line. This avoids
      // the parser/optimizer confusing company with location.
      const titleLine =
        title && company ? `${title} at ${company}` : title || company;
      if (titleLine) lines.push(titleLine);
      const meta = [entry.location, entry.duration]
        .map((v) => (v || "").trim())
        .filter(Boolean)
        .join(" | ");
      if (meta) lines.push(meta);
      (entry.responsibilities || []).forEach((bullet) => lines.push(`- ${bullet}`));
    });
  }
  if (data.projects?.length) {
    lines.push("", "PROJECTS");
    data.projects.forEach((entry) => {
      lines.push([entry.name, entry.link].filter(Boolean).join(" — "));
      (entry.responsibilities || []).forEach((bullet) => lines.push(`- ${bullet}`));
    });
  }
  if (data.education?.length) {
    lines.push("", "EDUCATION");
    data.education.forEach((entry) => {
      const header = [entry.qualification, entry.institution].filter(Boolean).join(" — ");
      const meta = [entry.location, entry.duration].filter(Boolean).join(" | ");
      lines.push([header, meta].filter(Boolean).join(" | "));
      (entry.details || []).forEach((detail) => lines.push(`- ${detail}`));
    });
  }
  if (data.certifications?.length) {
    lines.push("", "CERTIFICATIONS");
    data.certifications.forEach((cert) => lines.push(`- ${cert}`));
  }
  if (data.languages?.length) {
    lines.push("", "LANGUAGES");
    data.languages.forEach((language) => lines.push(`- ${language}`));
  }
  (data.additionalSections || []).forEach((section) => {
    lines.push("", (section.title || "").toUpperCase());
    (section.items || []).forEach((item) => lines.push(`- ${item}`));
  });

  return lines.join("\n").trim();
};

// Validation used by the wizard to gate mandatory steps.
export const stepHasContent = {
  personal: (draft: BaseResumeDraft) =>
    Boolean(
      draft.candidateName.trim() &&
        draft.email.trim() &&
        // Experience (years) is required — it drives the experience-relevance
        // score directly, so it must always be present.
        draft.experienceYears.trim() &&
        Number.isFinite(Number(draft.experienceYears))
    ),
  summary: (draft: BaseResumeDraft) => Boolean(draft.summary.trim()),
  skills: (draft: BaseResumeDraft) =>
    draft.skillCategories.some((category) => category.items.length),
  education: (draft: BaseResumeDraft) =>
    draft.educations.some(
      (entry) => entry.qualification.trim() || entry.institution.trim()
    ),
};

// ---- Photo -----------------------------------------------------------------

export type ResumePhotoField = {
  hasPhoto: boolean;
  url: string;
  uploading: boolean;
  onSelect: (file: File) => void;
  onRemove: () => void;
};

// Owns the photo for whoever holds the draft (the wizard, the Base Resume
// editor). Uploads happen straight away so the preview can show the photo; the
// path itself is saved with the rest of the resume.
export const useResumePhotoField = (
  userId: string | undefined,
  draft: BaseResumeDraft,
  update: (patch: Partial<BaseResumeDraft>) => void
): ResumePhotoField => {
  const [uploading, setUploading] = useState(false);
  const url = useResumePhotoUrl(draft.photo);
  const updateRef = useRef(update);
  updateRef.current = update;

  // Resumes saved before photos moved here carry no photo field — adopt the
  // photo from the retired profile page, if there is one.
  const needsLegacyPhoto = draft.photo === undefined;
  useEffect(() => {
    if (!needsLegacyPhoto || !userId) return;
    let cancelled = false;
    loadLegacyProfilePhotoPath(userId).then((path) => {
      if (!cancelled && path) updateRef.current({ photo: path });
    });
    return () => {
      cancelled = true;
    };
  }, [needsLegacyPhoto, userId]);

  const onSelect = async (file: File) => {
    if (!userId) {
      toast.error("Please log in again to add a photo.");
      return;
    }
    setUploading(true);
    try {
      const path = await uploadResumePhoto(userId, file);
      updateRef.current({ photo: path });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't upload that photo.");
    } finally {
      setUploading(false);
    }
  };

  return {
    hasPhoto: Boolean(draft.photo),
    url,
    uploading,
    onSelect,
    onRemove: () => updateRef.current({ photo: "" }),
  };
};

const PhotoField = ({ photo }: { photo: ResumePhotoField }) => (
  <div className="mb-6 flex items-center gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4">
    <div
      className={`flex h-[72px] w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white text-slate-300 ${
        photo.url ? "shadow-sm ring-1 ring-slate-200" : "border-2 border-dashed border-slate-200"
      }`}
    >
      {photo.uploading ? (
        <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
      ) : photo.url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo.url} alt="Your resume photo" className="h-full w-full object-cover" />
      ) : (
        <User className="h-6 w-6" />
      )}
    </div>
    <div className="min-w-0 flex-1">
      <p className="text-sm font-semibold text-slate-800">
        Photo <span className="font-normal text-slate-500">(optional)</span>
      </p>
      <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
        Shown only on templates that use one: Europass, Middle East and Portrait. The US,
        UK and Australian templates never show it.
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <label
          className={`relative inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 focus-within:ring-4 focus-within:ring-brand/10 md:h-8 ${
            photo.uploading ? "pointer-events-none opacity-60" : ""
          }`}
        >
          <Camera className="h-3.5 w-3.5" />
          {photo.uploading ? "Uploading…" : photo.hasPhoto ? "Change photo" : "Upload photo"}
          <input
            type="file"
            accept={RESUME_PHOTO_ACCEPT}
            className="sr-only"
            disabled={photo.uploading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Reset so choosing the same file again still fires onChange.
              event.target.value = "";
              if (file) photo.onSelect(file);
            }}
          />
        </label>
        {photo.hasPhoto && !photo.uploading ? (
          <Button
            type="button"
            variant="ghost"
            className="h-9 rounded-full px-3 text-xs text-slate-600 md:h-8"
            onClick={photo.onRemove}
          >
            Remove
          </Button>
        ) : null}
      </div>
    </div>
  </div>
);

// ---- Section cards ---------------------------------------------------------

export const PersonalDetailsCard = ({
  draft,
  update,
  photo,
}: {
  draft: BaseResumeDraft;
  update: (patch: Partial<BaseResumeDraft>) => void;
  // Omit to hide the photo control (e.g. where there's no signed-in user).
  photo?: ResumePhotoField;
}) => {
  const personal = draft.personal || {};
  const [showRegional, setShowRegional] = useState(() =>
    PERSONAL_DETAIL_FIELDS.some(({ key }) => (personal[key] || "").trim())
  );

  return (
    <SectionCard icon={User} title="Personal details">
      {photo ? <PhotoField photo={photo} /> : null}
      {/* One column on phones: two would cut an email or link off mid-word. */}
      <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <span className={labelClass}>Full name</span>
          <input
            className={inputClass}
            value={draft.candidateName}
            onChange={(event) => update({ candidateName: event.target.value })}
            placeholder="Jane Doe"
          />
        </div>
        <div className="space-y-1.5">
          <span className={labelClass}>Professional title</span>
          <input
            className={inputClass}
            value={draft.designation}
            onChange={(event) => update({ designation: event.target.value })}
            placeholder="Project Coordinator"
          />
        </div>
        <div className="space-y-1.5">
          <span className={labelClass}>
            Experience (years) <span className="text-red-500">*</span>
          </span>
          <input
            className={inputClass}
            value={draft.experienceYears}
            onChange={(event) => update({ experienceYears: event.target.value })}
            inputMode="decimal"
            placeholder="3"
          />
        </div>
        <div className="space-y-1.5">
          <span className={labelClass}>Location</span>
          <input
            className={inputClass}
            value={draft.location}
            onChange={(event) => update({ location: event.target.value })}
            placeholder="City, Country"
          />
        </div>
        <div className="space-y-1.5">
          <span className={labelClass}>Email</span>
          <input
            className={inputClass}
            value={draft.email}
            onChange={(event) => update({ email: event.target.value })}
            placeholder="jane@email.com"
          />
        </div>
        <div className="space-y-1.5">
          <span className={labelClass}>Phone</span>
          <input
            className={inputClass}
            value={draft.phone}
            onChange={(event) => update({ phone: event.target.value })}
            placeholder="+1 555 0100"
          />
        </div>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
        {LINK_FIELDS.map(({ key, label, placeholder, Icon }) => (
          <div key={key} className="space-y-1.5">
            <span className={labelClass}>{label}</span>
            <div className="relative">
              <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className={`${inputClass} pl-10`}
                value={draft.links[key]}
                onChange={(event) =>
                  update({ links: { ...draft.links, [key]: event.target.value } })
                }
                placeholder={placeholder}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-50/60">
        <button
          type="button"
          onClick={() => setShowRegional((open) => !open)}
          aria-expanded={showRegional}
          className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-slate-100/60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-brand/10"
        >
          <span>
            <span className="block text-sm font-semibold text-slate-800">Regional details</span>
            <span className="mt-0.5 block text-xs text-slate-500">
              Optional — shown only on templates whose region expects them
            </span>
          </span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
              showRegional ? "rotate-180" : ""
            }`}
          />
        </button>
        {showRegional ? (
          <div className="border-t border-slate-200/80 px-4 pb-4 pt-4 animate-in fade-in-0 slide-in-from-top-1 duration-200 motion-reduce:animate-none">
            <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
              {PERSONAL_DETAIL_FIELDS.map(({ key, label, placeholder }) => (
                <div key={key} className="space-y-1.5">
                  <span className={labelClass}>{label}</span>
                  <input
                    className={inputClass}
                    value={personal[key] || ""}
                    onChange={(event) =>
                      update({ personal: { ...personal, [key]: event.target.value } })
                    }
                    placeholder={placeholder}
                  />
                </div>
              ))}
            </div>
            <p className="mt-3.5 text-xs leading-relaxed text-slate-500">
              Each template shows only what employers in that region expect. The US, UK
              and Australian templates never show your date of birth, nationality, gender
              or marital status.
            </p>
          </div>
        ) : null}
      </div>
    </SectionCard>
  );
};

export const SkillsCard = ({
  value,
  onChange,
}: {
  value: SkillCategory[];
  onChange: (next: SkillCategory[]) => void;
}) => {
  const [skillInput, setSkillInput] = useState("");
  const [categorizing, setCategorizing] = useState(false);

  const addSkillToCategory = (
    categories: SkillCategory[],
    category: string,
    skill: string
  ): SkillCategory[] => {
    const key = category.trim().toLowerCase();
    const existing = categories.find((item) => item.category.toLowerCase() === key);
    if (existing) {
      if (existing.items.some((item) => item.toLowerCase() === skill.toLowerCase())) {
        return categories;
      }
      return categories.map((item) =>
        item === existing ? { ...item, items: [...item.items, skill] } : item
      );
    }
    return [...categories, { category: category.trim() || "Other", items: [skill] }];
  };

  const handleAddSkill = async () => {
    const skill = skillInput.trim();
    if (!skill || categorizing) return;
    setCategorizing(true);
    try {
      const result = await callAssist({
        action: "categorize-skill",
        skill,
        existingCategories: value.map((category) => category.category),
      });
      const category = result?.success ? result.category : "Other";
      onChange(addSkillToCategory(value, category, skill));
      setSkillInput("");
    } catch (error) {
      console.error(error);
      onChange(addSkillToCategory(value, "Other", skill));
      setSkillInput("");
    } finally {
      setCategorizing(false);
    }
  };

  const removeSkill = (category: string, skill: string) =>
    onChange(
      value
        .map((item) =>
          item.category === category
            ? { ...item, items: item.items.filter((v) => v !== skill) }
            : item
        )
        .filter((item) => item.items.length)
    );

  return (
    <SectionCard icon={Wrench} title="Skills">
      <div className="relative">
        <input
          aria-label="Add a skill"
          className={`${inputClass} pr-[4.5rem]`}
          value={skillInput}
          onChange={(event) => setSkillInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              handleAddSkill();
            }
          }}
          placeholder="Type a skill and press Enter (e.g. React) — we'll categorize it"
        />
        {/* Enter adds too; this is for phones, whose keyboards may not
            show Enter, and for anyone who'd rather click. */}
        <button
          type="button"
          onClick={handleAddSkill}
          disabled={categorizing || !skillInput.trim()}
          className="absolute right-1.5 top-1/2 inline-flex h-8 -translate-y-1/2 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition-opacity hover:bg-slate-800 disabled:opacity-30 md:h-7"
        >
          {categorizing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Add
        </button>
      </div>
      {value.length > 0 ? (
        <div className="mt-5 space-y-4">
          {value.map((category, index) => (
            <div key={`${category.category}-${index}`}>
              <p className="mb-2 text-[13px] font-medium text-slate-500">
                {category.category}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {category.items.map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white py-1 pl-3 pr-1 text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] animate-in fade-in-0 zoom-in-95 duration-200 motion-reduce:animate-none"
                  >
                    {skill}
                    <button
                      type="button"
                      aria-label={`Remove ${skill}`}
                      className="flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 md:h-5 md:w-5"
                      onClick={() => removeSkill(category.category, skill)}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-4 rounded-2xl bg-slate-50 px-4 py-3.5 text-sm text-slate-500">
          No skills yet. Add them one at a time — each is sorted into a category.
        </p>
      )}
    </SectionCard>
  );
};

export const SummaryCard = ({
  draft,
  update,
  assist,
}: {
  draft: BaseResumeDraft;
  update: (patch: Partial<BaseResumeDraft>) => void;
  assist: Assist;
}) => {
  const generateSummary = () => {
    const hasExperience = draft.experiences.some(
      (entry) => entry.company.trim() || entry.text.trim()
    );
    if (!draft.designation.trim() || draft.skillCategories.length === 0 || !hasExperience) {
      toast.info(
        "Add your professional title, work experience, and a few skills first to generate a summary."
      );
      return;
    }
    assist.run(SUMMARY_KEY, async () => {
      try {
        const highlights = draft.experiences
          .filter((entry) => entry.company.trim() || entry.text.trim())
          .map(
            (entry) =>
              `${entry.designation || ""} at ${entry.company || ""}: ${entry.text.replace(
                /\n/g,
                " "
              )}`
          );
        const result = await callAssist({
          action: "generate-summary",
          designation: draft.designation,
          experienceYears: draft.experienceYears,
          skills: draftToResumeData(draft).skills,
          experience: highlights,
        });
        if (result?.success && result.summary) return result.summary as string;
        toast.error(result?.message || "Could not generate a summary.");
      } catch (error) {
        console.error(error);
        toast.error("Could not generate a summary right now.");
      }
      return null;
    });
  };

  return (
    <SectionCard icon={FileText} title="Summary">
      <div className="relative">
        <textarea
          className={`${inputClass} min-h-[110px] resize-y leading-relaxed md:pb-12`}
          value={draft.summary}
          readOnly={assist.pending(SUMMARY_KEY)}
          onChange={(event) => update({ summary: event.target.value })}
          placeholder="A short professional summary — or generate one from your details."
        />
        <AssistButtons
          assist={assist}
          field={SUMMARY_KEY}
          icon={Sparkles}
          label="Generate summary"
          doneLabel="Generated"
          onRun={generateSummary}
        />
      </div>
    </SectionCard>
  );
};

export const ExperienceCard = ({
  value,
  onChange,
  assist,
}: {
  value: ExperienceDraft[];
  onChange: (next: ExperienceDraft[]) => void;
  assist: Assist;
}) => {
  const updateEntry = (index: number, patch: Partial<ExperienceDraft>) =>
    onChange(value.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  const addEntry = () => onChange([...value, emptyExperience()]);
  const removeEntry = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
    assist.removeEntry("experience", index);
  };
  // Swaps a role with its neighbour; Rephrase state moves with it.
  const moveEntry = (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (target < 0 || target >= value.length) return;
    const next = value.slice();
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
    assist.swapEntries("experience", index, target);
  };

  const rephrase = (index: number) => {
    const entry = value[index];
    if (!entry.text.trim()) {
      toast.info("Write a few lines about what you did first.");
      return;
    }
    assist.run(assistKey("experience", index), async () => {
      try {
        const result = await callAssist({
          action: "rephrase-experience",
          designation: entry.designation,
          company: entry.company,
          text: entry.text,
        });
        if (result?.success && Array.isArray(result.bullets) && result.bullets.length) {
          return result.bullets.join("\n") as string;
        }
        toast.error(result?.message || "Could not rephrase this experience.");
      } catch (error) {
        console.error(error);
        toast.error("Could not rephrase this experience right now.");
      }
      return null;
    });
  };

  return (
    <SectionCard
      icon={Briefcase}
      title="Experience"
    >
      <div className="space-y-4">
        {value.map((entry, index) => (
          <div key={index} className="flex gap-2.5">
            {/* Order on the page is order on the resume: up and down to rearrange. */}
            {value.length > 1 ? (
              <div className="flex shrink-0 flex-col gap-1.5 pt-3.5">
                <button
                  type="button"
                  aria-label={`Move experience ${index + 1} up`}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-sm transition-colors hover:border-slate-300 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/10 disabled:pointer-events-none disabled:opacity-30 md:h-8 md:w-8"
                  onClick={() => moveEntry(index, -1)}
                  disabled={index === 0}
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Move experience ${index + 1} down`}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-sm transition-colors hover:border-slate-300 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/10 disabled:pointer-events-none disabled:opacity-30 md:h-8 md:w-8"
                  onClick={() => moveEntry(index, 1)}
                  disabled={index === value.length - 1}
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </div>
            ) : null}
            <div className={`min-w-0 flex-1 space-y-4 ${entryClass}`}>
              <EntryHeader
                number={index + 1}
                title={entry.designation.trim() || "New role"}
                subtitle={entry.company.trim() ? `at ${entry.company.trim()}` : undefined}
                removeLabel="Remove role"
                onRemove={value.length > 1 ? () => removeEntry(index) : undefined}
              />
              <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className={labelClass}>Designation</span>
                  <input
                    className={inputClass}
                    value={entry.designation}
                    onChange={(event) =>
                      updateEntry(index, { designation: event.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <span className={labelClass}>Company</span>
                  <input
                    className={inputClass}
                    value={entry.company}
                    onChange={(event) => updateEntry(index, { company: event.target.value })}
                  />
                </div>
                <DurationPicker
                  className="sm:col-span-2"
                  value={entry.duration}
                  onChange={(duration) => updateEntry(index, { duration })}
                  labelClass={labelClass}
                  triggerClass={inputClass}
                />
                <div className="space-y-1.5 sm:col-span-2">
                  <span className={labelClass}>Location</span>
                  <input
                    className={inputClass}
                    value={entry.location}
                    onChange={(event) => updateEntry(index, { location: event.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <span className={labelClass}>
                  What did you do at this company? (add at least 2-3 lines)
                </span>
                <div className="relative">
                  <textarea
                    className={`${inputClass} min-h-[96px] resize-y leading-relaxed md:pb-12`}
                    value={entry.text}
                    readOnly={assist.pending(assistKey("experience", index))}
                    onChange={(event) => updateEntry(index, { text: event.target.value })}
                    placeholder="Describe your work here, then tap Rephrase to turn it into sharp, ATS-friendly bullet points."
                  />
                  <AssistButtons
                    assist={assist}
                    field={assistKey("experience", index)}
                    icon={Wand2}
                    label="Rephrase"
                    doneLabel="Rephrased"
                    onRun={() => rephrase(index)}
                  />
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <AddEntryButton label="Add role" onClick={addEntry} />
    </SectionCard>
  );
};

export const ProjectsCard = ({
  value,
  onChange,
  assist,
}: {
  value: ProjectDraft[];
  onChange: (next: ProjectDraft[]) => void;
  assist: Assist;
}) => {
  const updateEntry = (index: number, patch: Partial<ProjectDraft>) =>
    onChange(value.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  const addEntry = () => onChange([...value, emptyProject()]);
  const removeEntry = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
    assist.removeEntry("project", index);
  };

  const rephrase = (index: number) => {
    const entry = value[index];
    if (!entry.text.trim()) {
      toast.info("Write a few lines about the project first.");
      return;
    }
    assist.run(assistKey("project", index), async () => {
      try {
        const result = await callAssist({
          action: "rephrase-experience",
          designation: "Project contributor",
          company: entry.name,
          text: entry.text,
        });
        if (result?.success && Array.isArray(result.bullets) && result.bullets.length) {
          return result.bullets.join("\n") as string;
        }
        toast.error(result?.message || "Could not rephrase this project.");
      } catch (error) {
        console.error(error);
        toast.error("Could not rephrase this project right now.");
      }
      return null;
    });
  };

  return (
    <SectionCard
      icon={FolderGit2}
      title="Projects"
    >
      <div className="space-y-4">
        {value.map((entry, index) => (
          <div key={index} className={`space-y-4 ${entryClass}`}>
            <EntryHeader
              number={index + 1}
              title={entry.name.trim() || "New project"}
              removeLabel="Remove project"
              onRemove={value.length > 1 ? () => removeEntry(index) : undefined}
            />
            <div>
              <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className={labelClass}>Project name</span>
                  <input
                    className={inputClass}
                    value={entry.name}
                    onChange={(event) => updateEntry(index, { name: event.target.value })}
                    placeholder="Portfolio website"
                  />
                </div>
                <div className="space-y-1.5">
                  <span className={labelClass}>Link</span>
                  <input
                    className={inputClass}
                    value={entry.link}
                    onChange={(event) => updateEntry(index, { link: event.target.value })}
                    placeholder="github.com/you/project"
                  />
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <span className={labelClass}>
                What was this project about? (add at least 2-3 lines)
              </span>
              <div className="relative">
                <textarea
                  className={`${inputClass} min-h-[96px] resize-y leading-relaxed md:pb-12`}
                  value={entry.text}
                  readOnly={assist.pending(assistKey("project", index))}
                  onChange={(event) => updateEntry(index, { text: event.target.value })}
                  placeholder="Describe the project, then tap Rephrase to turn it into sharp, ATS-friendly bullet points."
                />
                <AssistButtons
                  assist={assist}
                  field={assistKey("project", index)}
                  icon={Wand2}
                  label="Rephrase"
                  doneLabel="Rephrased"
                  onRun={() => rephrase(index)}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
      <AddEntryButton label="Add project" onClick={addEntry} />
    </SectionCard>
  );
};

export const EducationCard = ({
  value,
  onChange,
}: {
  value: EducationDraft[];
  onChange: (next: EducationDraft[]) => void;
}) => {
  const updateEntry = (index: number, patch: Partial<EducationDraft>) =>
    onChange(value.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  const addEntry = () => onChange([...value, emptyEducation()]);
  const removeEntry = (index: number) => onChange(value.filter((_, i) => i !== index));

  return (
    <SectionCard
      icon={GraduationCap}
      title="Education"
    >
      <div className="space-y-4">
        {value.map((entry, index) => (
          <div key={index} className={`space-y-4 ${entryClass}`}>
            <EntryHeader
              number={index + 1}
              title={entry.qualification.trim() || "New qualification"}
              subtitle={entry.institution.trim() ? `at ${entry.institution.trim()}` : undefined}
              removeLabel="Remove education"
              onRemove={value.length > 1 ? () => removeEntry(index) : undefined}
            />
            <div>
              <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className={labelClass}>Qualification</span>
                  <input
                    className={inputClass}
                    value={entry.qualification}
                    onChange={(event) =>
                      updateEntry(index, { qualification: event.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <span className={labelClass}>Institution</span>
                  <input
                    className={inputClass}
                    value={entry.institution}
                    onChange={(event) =>
                      updateEntry(index, { institution: event.target.value })
                    }
                  />
                </div>
                <DurationPicker
                  className="sm:col-span-2"
                  value={entry.duration}
                  onChange={(duration) => updateEntry(index, { duration })}
                  labelClass={labelClass}
                  triggerClass={inputClass}
                />
                <div className="space-y-1.5 sm:col-span-2">
                  <span className={labelClass}>Location</span>
                  <input
                    className={inputClass}
                    value={entry.location}
                    onChange={(event) => updateEntry(index, { location: event.target.value })}
                  />
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <span className={labelClass}>Details (optional — one per line)</span>
              <textarea
                className={`${inputClass} min-h-[64px] resize-y leading-relaxed`}
                value={entry.details}
                onChange={(event) => updateEntry(index, { details: event.target.value })}
                placeholder="Honors, relevant coursework, GPA…"
              />
            </div>
          </div>
        ))}
      </div>
      <AddEntryButton label="Add education" onClick={addEntry} />
    </SectionCard>
  );
};

export const CertificationsCard = ({
  value,
  onChange,
}: {
  value: CertificationDraft[];
  onChange: (next: CertificationDraft[]) => void;
}) => {
  const updateEntry = (index: number, patch: Partial<CertificationDraft>) =>
    onChange(value.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  const addEntry = () => onChange([...value, { title: "", link: "" }]);
  const removeEntry = (index: number) => onChange(value.filter((_, i) => i !== index));

  return (
    <SectionCard
      icon={Award}
      title="Certifications"
    >
      <div className="space-y-4">
        {value.map((entry, index) => (
          <div key={index} className="flex items-end gap-2.5">
            <div className="grid flex-1 grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className={labelClass}>Title</span>
                <input
                  className={inputClass}
                  value={entry.title}
                  onChange={(event) => updateEntry(index, { title: event.target.value })}
                  placeholder="Google Project Management"
                />
              </div>
              <div className="space-y-1.5">
                <span className={labelClass}>Link</span>
                <input
                  className={inputClass}
                  value={entry.link}
                  onChange={(event) => updateEntry(index, { link: event.target.value })}
                  placeholder="https://credential…"
                />
              </div>
            </div>
            {value.length > 1 ? (
              <button
                type="button"
                aria-label="Remove certification"
                className={removeButtonClass}
                onClick={() => removeEntry(index)}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <AddEntryButton label="Add certification" onClick={addEntry} />
    </SectionCard>
  );
};

export const LanguagesCard = ({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) => {
  const updateEntry = (index: number, next: string) =>
    onChange(value.map((entry, i) => (i === index ? next : entry)));
  const addEntry = () => onChange([...value, ""]);
  const removeEntry = (index: number) => onChange(value.filter((_, i) => i !== index));

  return (
    <SectionCard
      icon={LanguagesIcon}
      title="Languages"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {value.map((language, index) => (
          <div key={index} className="flex items-center gap-2">
            <input
              className={inputClass}
              value={language}
              onChange={(event) => updateEntry(index, event.target.value)}
              placeholder="English"
            />
            {value.length > 1 ? (
              <button
                type="button"
                aria-label="Remove language"
                className={removeButtonClass}
                onClick={() => removeEntry(index)}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <AddEntryButton label="Add language" onClick={addEntry} />
    </SectionCard>
  );
};

// Additional sections carry an editable title (awards, publications, volunteering…).
export const AdditionalSectionsCard = ({
  value,
  onChange,
}: {
  value: AdditionalSectionDraft[];
  onChange: (next: AdditionalSectionDraft[]) => void;
}) => {
  const updateEntry = (index: number, patch: Partial<AdditionalSectionDraft>) =>
    onChange(value.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  const addEntry = () => onChange([...value, emptyAdditionalSection()]);
  const removeEntry = (index: number) => onChange(value.filter((_, i) => i !== index));

  return (
    <SectionCard
      icon={FileText}
      title="Additional sections"
    >
      {value.length === 0 ? (
        <p className="rounded-2xl bg-slate-50 px-4 py-3.5 text-sm leading-relaxed text-slate-500">
          Extra sections found in your resume (awards, publications, volunteering…) appear
          here. You can rename each section title and edit its contents.
        </p>
      ) : (
        <div className="space-y-4">
          {value.map((entry, index) => (
            <div key={index} className={`space-y-4 ${entryClass}`}>
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1.5">
                  <span className={labelClass}>Section title</span>
                  <input
                    className={inputClass}
                    value={entry.title}
                    onChange={(event) => updateEntry(index, { title: event.target.value })}
                    placeholder="Awards"
                  />
                </div>
                <button
                  type="button"
                  aria-label="Remove section"
                  className={removeButtonClass}
                  onClick={() => removeEntry(index)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-1.5">
                <span className={labelClass}>Items (one per line)</span>
                <textarea
                  className={`${inputClass} min-h-[72px] resize-y leading-relaxed`}
                  value={entry.text}
                  onChange={(event) => updateEntry(index, { text: event.target.value })}
                  placeholder="One item per line"
                />
              </div>
            </div>
          ))}
        </div>
      )}
      <AddEntryButton label="Add section" onClick={addEntry} />
    </SectionCard>
  );
};
