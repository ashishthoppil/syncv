"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { toast } from "react-toastify";
import {
  Award,
  Briefcase,
  FileText,
  FolderGit2,
  GraduationCap,
  Languages as LanguagesIcon,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  UserRound,
  Wand2,
  Wrench,
  X,
} from "lucide-react";
import {
  AddEntryButton,
  EntryHeader,
  SectionCard,
  entryClass,
  inputClass,
  labelClass,
  removeButtonClass,
} from "@/components/dashboard/resume-form";
import {
  renderResumeFromData,
  type ResumeContact,
  type ResumeData,
} from "@/components/resume-templates/render";
import {
  ResumeTemplateId,
  ResumeTemplateThemeOverrides,
} from "@/components/resume-templates/types";
import {
  AssistButtons,
  SUMMARY_KEY,
  assistKey,
  readAssistField,
  settledAssist,
  useAssist,
  writeAssistField,
  type AssistHistory,
} from "@/components/dashboard/cv-assist";
import { authedFetch } from "@/lib/authed-fetch";
import { DurationPicker } from "@/components/dashboard/duration-picker";

type ResumeEditorProps = {
  data: ResumeData;
  onChange: (next: ResumeData) => void;
  templateId: ResumeTemplateId;
  candidateName: string;
  designation?: string;
  experienceYears?: string;
  photoUrl?: string;
  overrides?: ResumeTemplateThemeOverrides;
  useContactIcons?: boolean;
  /**
   * Name and designation live outside ResumeData (they're host state), so
   * their fields only render when the host provides these callbacks.
   */
  onCandidateNameChange?: (value: string) => void;
  onDesignationChange?: (value: string) => void;
  /**
   * When false, render only the editable fields (no built-in live preview) so
   * the host can place the preview in its own pane. Defaults to true.
   */
  showPreview?: boolean;
  /**
   * Pass a ref if the host unmounts the editor while its data stays live (the
   * optimize preview does, behind its Design tab and Cover letter view). The
   * next mount then gets back the exact drafts — re-seeding from data drops
   * empty rows, which would shift entry indexes — and keeps used Rephrase /
   * Generate buttons used.
   */
  session?: MutableRefObject<ResumeEditorSession | null>;
  /**
   * Render only these sections, in the editor's own order — the phone flow
   * edits one section at a time. Omit for the whole editor.
   */
  sections?: ResumeEditorSection[];
  /**
   * Where the editor's messages go — an assist that failed, or one that needs
   * more input first. Toasts when omitted; the phone flow shows them inline.
   */
  onNotice?: (tone: "info" | "error", message: string) => void;
};

export type ResumeEditorSection =
  | "contact"
  | "skills"
  | "summary"
  | "experience"
  | "projects"
  | "education"
  | "certifications"
  | "languages"
  | "additional";

type ExperienceDraft = {
  designation: string;
  company: string;
  location: string;
  duration: string;
  text: string;
};
type ProjectDraft = { name: string; link: string; text: string };
type EducationDraft = {
  qualification: string;
  institution: string;
  location: string;
  duration: string;
  details: string;
};
type CertificationDraft = { title: string; link: string };
type AdditionalSectionDraft = { title: string; text: string };
type SkillCategory = { category: string; items: string[] };
type ContactLinkDraft = { label: string; url: string };
type ContactDraft = {
  email: string;
  phone: string;
  location: string;
  links: ContactLinkDraft[];
};
type Drafts = {
  contact: ContactDraft;
  skillCategories: SkillCategory[];
  summary: string;
  experiences: ExperienceDraft[];
  projects: ProjectDraft[];
  educations: EducationDraft[];
  certifications: CertificationDraft[];
  languages: string[];
  additionalSections: AdditionalSectionDraft[];
};

export type ResumeEditorSession = {
  // The data these drafts produced — only restored while the host still holds it.
  data: ResumeData;
  drafts: Drafts;
  assist: AssistHistory;
};


const splitLines = (value: string) =>
  value
    .split("\n")
    .map((line) => line.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);

const emptyExperience = (): ExperienceDraft => ({
  designation: "",
  company: "",
  location: "",
  duration: "",
  text: "",
});
const emptyEducation = (): EducationDraft => ({
  qualification: "",
  institution: "",
  location: "",
  duration: "",
  details: "",
});
const emptyProject = (): ProjectDraft => ({ name: "", link: "", text: "" });

// Parse "Category: a, b, c" skill strings into grouped chips.
const parseSkillStrings = (skills: string[] = []): SkillCategory[] => {
  const categories: SkillCategory[] = [];
  const byKey = new Map<string, SkillCategory>();
  skills.forEach((line) => {
    const match = String(line).match(/^([^:]+):\s*(.*)$/);
    const category = match ? match[1].trim() : "Skills";
    const itemsStr = match ? match[2] : String(line);
    const items = itemsStr
      .split(/[,;]/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (!items.length) return;
    const key = category.toLowerCase();
    let cat = byKey.get(key);
    if (!cat) {
      cat = { category, items: [] };
      byKey.set(key, cat);
      categories.push(cat);
    }
    items.forEach((item) => {
      if (!cat!.items.some((existing) => existing.toLowerCase() === item.toLowerCase())) {
        cat!.items.push(item);
      }
    });
  });
  return categories;
};

// Split a certification string ("Name — Issuer — https://…") into title + link.
const parseCertification = (raw: string): CertificationDraft => {
  const value = String(raw || "").trim();
  const match = value.match(/(https?:\/\/[^\s|]+)/i);
  if (match) {
    const link = match[1];
    const title = value
      .slice(0, match.index)
      .replace(/[—–-]+\s*$/, "")
      .trim();
    return { title: title || value.replace(link, "").trim(), link };
  }
  return { title: value, link: "" };
};

const seedFromData = (data: ResumeData): Drafts => ({
  contact: {
    email: data.contact?.email || "",
    phone: data.contact?.phone || "",
    location: data.contact?.location || "",
    links: (data.contact?.links || []).map((link) => ({
      label: link.label || "",
      url: link.url || "",
    })),
  },
  skillCategories: parseSkillStrings(data.skills || []),
  summary: data.summary || "",
  experiences:
    data.experience && data.experience.length
      ? data.experience.map((entry) => ({
          designation: entry.designation || "",
          company: entry.company || "",
          location: entry.location || "",
          duration: entry.duration || "",
          text: (entry.responsibilities || []).join("\n"),
        }))
      : [emptyExperience()],
  projects: (data.projects || []).map((entry) => ({
    name: entry.name || "",
    link: entry.link || "",
    text: (entry.responsibilities || []).join("\n"),
  })),
  educations:
    data.education && data.education.length
      ? data.education.map((entry) => ({
          qualification: entry.qualification || "",
          institution: entry.institution || "",
          location: entry.location || "",
          duration: entry.duration || "",
          details: (entry.details || []).join("\n"),
        }))
      : [emptyEducation()],
  certifications: (data.certifications || []).map(parseCertification),
  languages: data.languages && data.languages.length ? data.languages : [],
  additionalSections: (data.additionalSections || []).map((section) => ({
    title: section.title || "",
    text: (section.items || []).join("\n"),
  })),
});

const draftContactToData = (contact: ContactDraft): ResumeContact | undefined => {
  const email = contact.email.trim();
  const phone = contact.phone.trim();
  const location = contact.location.trim();
  const links = contact.links
    .filter((link) => link.url.trim())
    .map((link) => ({
      label: link.label.trim() || undefined,
      url: link.url.trim(),
    }));
  if (!email && !phone && !location && !links.length) return undefined;
  return { email, phone, location, links };
};

const draftsToData = (drafts: Drafts): ResumeData => ({
  contact: draftContactToData(drafts.contact),
  summary: drafts.summary.trim(),
  skills: drafts.skillCategories
    .filter((category) => category.items.length)
    .map((category) => `${category.category}: ${category.items.join(", ")}`),
  experience: drafts.experiences.map((entry) => ({
    designation: entry.designation.trim(),
    company: entry.company.trim(),
    location: entry.location.trim(),
    duration: entry.duration.trim(),
    responsibilities: splitLines(entry.text),
  })),
  projects: drafts.projects
    .filter((entry) => entry.name.trim() || splitLines(entry.text).length)
    .map((entry) => ({
      name: entry.name.trim(),
      meta: "",
      link: entry.link.trim(),
      responsibilities: splitLines(entry.text),
    })),
  education: drafts.educations.map((entry) => ({
    qualification: entry.qualification.trim(),
    institution: entry.institution.trim(),
    location: entry.location.trim(),
    duration: entry.duration.trim(),
    details: splitLines(entry.details),
  })),
  certifications: drafts.certifications
    .filter((cert) => cert.title.trim())
    .map((cert) =>
      cert.link.trim() ? `${cert.title.trim()} — ${cert.link.trim()}` : cert.title.trim()
    ),
  languages: drafts.languages.map((language) => language.trim()).filter(Boolean),
  additionalSections: drafts.additionalSections
    .map((section) => ({
      title: section.title.trim(),
      items: splitLines(section.text),
    }))
    .filter((section) => section.title && section.items.length),
});

const callAssist = async (payload: Record<string, unknown>) => {
  const response = await authedFetch("/api/cv-assist", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return response.json();
};

// The same pieces as the Resumes editor and onboarding, so every resume form
// in the app looks and behaves alike.
const addEntryButton = (label: string, onClick: () => void) => (
  <AddEntryButton label={label} onClick={onClick} />
);

export const ResumeEditor = ({
  data,
  onChange,
  templateId,
  candidateName,
  designation,
  experienceYears,
  photoUrl,
  overrides,
  useContactIcons,
  onCandidateNameChange,
  onDesignationChange,
  showPreview = true,
  session,
  sections,
  onNotice,
}: ResumeEditorProps) => {
  const notify = (tone: "info" | "error", message: string) => {
    if (onNotice) onNotice(tone, message);
    else if (tone === "error") toast.error(message);
    else toast.info(message);
  };

  const [restored] = useState(() =>
    session?.current?.data === data ? session.current : null
  );
  const [drafts, setDrafts] = useState<Drafts>(() => restored?.drafts ?? seedFromData(data));
  // Tracks the data identity we last seeded from / emitted, so an external data
  // change re-seeds the editor, but our own onChange echoes don't. Also holds
  // the drafts behind that data, current even before the re-render lands.
  const syncedRef = useRef<{ data: ResumeData; drafts: Drafts }>({ data, drafts });

  const commit = (next: Drafts) => {
    setDrafts(next);
    const emitted = draftsToData(next);
    syncedRef.current = { data: emitted, drafts: next };
    onChange(emitted);
  };

  const assist = useAssist(
    {
      read: (key) => readAssistField(syncedRef.current.drafts, key),
      write: (key, text) => commit(writeAssistField(syncedRef.current.drafts, key, text)),
    },
    restored?.assist
  );
  const resetAssist = assist.reset;

  useEffect(() => {
    if (data === syncedRef.current.data) return;
    const seeded = seedFromData(data);
    syncedRef.current = { data, drafts: seeded };
    setDrafts(seeded);
    resetAssist();
  }, [data, resetAssist]);

  useEffect(() => {
    if (session) {
      session.current = { ...syncedRef.current, assist: settledAssist(assist.history) };
    }
  });

  const [skillInput, setSkillInput] = useState("");
  const [categorizing, setCategorizing] = useState(false);

  const previewHtml = useMemo(
    () =>
      showPreview
        ? renderResumeFromData({
            data: draftsToData(drafts),
            templateId,
            candidateName,
            designation,
            photoUrl,
            overrides,
            useContactIcons,
          })
        : "",
    [
      showPreview,
      drafts,
      templateId,
      candidateName,
      designation,
      photoUrl,
      overrides,
      useContactIcons,
    ]
  );

  // ---- Contact ----
  const updateContact = (patch: Partial<ContactDraft>) =>
    commit({ ...drafts, contact: { ...drafts.contact, ...patch } });
  const updateContactLink = (index: number, patch: Partial<ContactLinkDraft>) =>
    updateContact({
      links: drafts.contact.links.map((link, i) =>
        i === index ? { ...link, ...patch } : link
      ),
    });
  const addContactLink = () =>
    updateContact({ links: [...drafts.contact.links, { label: "", url: "" }] });
  const removeContactLink = (index: number) =>
    updateContact({ links: drafts.contact.links.filter((_, i) => i !== index) });

  // ---- Skills ----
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
        existingCategories: drafts.skillCategories.map((category) => category.category),
      });
      const category = result?.success ? result.category : "Other";
      commit({
        ...drafts,
        skillCategories: addSkillToCategory(drafts.skillCategories, category, skill),
      });
      setSkillInput("");
    } catch (error) {
      console.error(error);
      commit({
        ...drafts,
        skillCategories: addSkillToCategory(drafts.skillCategories, "Other", skill),
      });
      setSkillInput("");
    } finally {
      setCategorizing(false);
    }
  };

  const removeSkill = (category: string, skill: string) =>
    commit({
      ...drafts,
      skillCategories: drafts.skillCategories
        .map((item) =>
          item.category === category
            ? { ...item, items: item.items.filter((value) => value !== skill) }
            : item
        )
        .filter((item) => item.items.length),
    });

  // ---- Summary ----
  const generateSummary = () => {
    const hasExperience = drafts.experiences.some(
      (entry) => entry.company.trim() || entry.text.trim()
    );
    if (!(designation || "").trim() || drafts.skillCategories.length === 0 || !hasExperience) {
      notify(
        "info",
        "Add a target title, work experience, and a few skills first to generate a summary."
      );
      return;
    }
    assist.run(SUMMARY_KEY, async () => {
      try {
        const highlights = drafts.experiences
          .filter((entry) => entry.company.trim() || entry.text.trim())
          .map(
            (entry) =>
              `${entry.designation || ""} at ${entry.company || ""}: ${entry.text.replace(/\n/g, " ")}`
          );
        const skills = drafts.skillCategories
          .filter((category) => category.items.length)
          .map((category) => `${category.category}: ${category.items.join(", ")}`);
        const result = await callAssist({
          action: "generate-summary",
          designation,
          experienceYears: experienceYears || "",
          skills,
          experience: highlights,
        });
        if (result?.success && result.summary) return result.summary as string;
        notify("error", result?.message || "Could not generate a summary.");
      } catch (error) {
        console.error(error);
        notify("error", "Could not generate a summary right now.");
      }
      return null;
    });
  };

  // ---- Experience ----
  const updateExperience = (index: number, patch: Partial<ExperienceDraft>) =>
    commit({
      ...drafts,
      experiences: drafts.experiences.map((entry, i) =>
        i === index ? { ...entry, ...patch } : entry
      ),
    });
  const addExperience = () =>
    commit({ ...drafts, experiences: [...drafts.experiences, emptyExperience()] });
  const removeExperience = (index: number) => {
    commit({ ...drafts, experiences: drafts.experiences.filter((_, i) => i !== index) });
    assist.removeEntry("experience", index);
  };

  const rephraseExperience = (index: number) => {
    const entry = drafts.experiences[index];
    if (!entry.text.trim()) {
      notify("info", "Write a few lines about what you did first.");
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
        notify("error", result?.message || "Could not rephrase this experience.");
      } catch (error) {
        console.error(error);
        notify("error", "Could not rephrase this experience right now.");
      }
      return null;
    });
  };

  // ---- Projects ----
  const updateProject = (index: number, patch: Partial<ProjectDraft>) =>
    commit({
      ...drafts,
      projects: drafts.projects.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)),
    });
  const addProject = () => commit({ ...drafts, projects: [...drafts.projects, emptyProject()] });
  const removeProject = (index: number) => {
    commit({ ...drafts, projects: drafts.projects.filter((_, i) => i !== index) });
    assist.removeEntry("project", index);
  };

  const rephraseProject = (index: number) => {
    const entry = drafts.projects[index];
    if (!entry.text.trim()) {
      notify("info", "Write a few lines about the project first.");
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
        notify("error", result?.message || "Could not rephrase this project.");
      } catch (error) {
        console.error(error);
        notify("error", "Could not rephrase this project right now.");
      }
      return null;
    });
  };

  // ---- Education ----
  const updateEducation = (index: number, patch: Partial<EducationDraft>) =>
    commit({
      ...drafts,
      educations: drafts.educations.map((entry, i) =>
        i === index ? { ...entry, ...patch } : entry
      ),
    });
  const addEducation = () =>
    commit({ ...drafts, educations: [...drafts.educations, emptyEducation()] });
  const removeEducation = (index: number) =>
    commit({ ...drafts, educations: drafts.educations.filter((_, i) => i !== index) });

  // ---- Certifications ----
  const updateCertification = (index: number, patch: Partial<CertificationDraft>) =>
    commit({
      ...drafts,
      certifications: drafts.certifications.map((entry, i) =>
        i === index ? { ...entry, ...patch } : entry
      ),
    });
  const addCertification = () =>
    commit({ ...drafts, certifications: [...drafts.certifications, { title: "", link: "" }] });
  const removeCertification = (index: number) =>
    commit({ ...drafts, certifications: drafts.certifications.filter((_, i) => i !== index) });

  // ---- Languages ----
  const updateLanguage = (index: number, value: string) =>
    commit({
      ...drafts,
      languages: drafts.languages.map((entry, i) => (i === index ? value : entry)),
    });
  const addLanguage = () => commit({ ...drafts, languages: [...drafts.languages, ""] });
  const removeLanguage = (index: number) =>
    commit({ ...drafts, languages: drafts.languages.filter((_, i) => i !== index) });

  // ---- Additional sections (awards, publications, speaking, volunteering…) ----
  const updateAdditionalSection = (index: number, patch: Partial<AdditionalSectionDraft>) =>
    commit({
      ...drafts,
      additionalSections: drafts.additionalSections.map((entry, i) =>
        i === index ? { ...entry, ...patch } : entry
      ),
    });
  const addAdditionalSection = () =>
    commit({
      ...drafts,
      additionalSections: [...drafts.additionalSections, { title: "", text: "" }],
    });
  const removeAdditionalSection = (index: number) =>
    commit({
      ...drafts,
      additionalSections: drafts.additionalSections.filter((_, i) => i !== index),
    });

  const shows = (section: ResumeEditorSection) => !sections || sections.includes(section);

  const fields = (
    <div className="space-y-5">
      {/* Contact information */}
      {shows("contact") ? (
        <SectionCard
          icon={UserRound}
          title="Contact information"
        >
          <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
            {onCandidateNameChange ? (
              <div className="space-y-1.5">
                <span className={labelClass}>Full name</span>
                <input
                  className={inputClass}
                  value={candidateName}
                  onChange={(event) => onCandidateNameChange(event.target.value)}
                  placeholder="Jane Doe"
                />
              </div>
            ) : null}
            {onDesignationChange ? (
              <div className="space-y-1.5">
                <span className={labelClass}>Designation</span>
                <input
                  className={inputClass}
                  value={designation || ""}
                  onChange={(event) => onDesignationChange(event.target.value)}
                  placeholder="Product Designer"
                />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <span className={labelClass}>Email</span>
              <input
                className={inputClass}
                type="email"
                value={drafts.contact.email}
                onChange={(event) => updateContact({ email: event.target.value })}
                placeholder="you@example.com"
              />
            </div>
            <div className="space-y-1.5">
              <span className={labelClass}>Phone</span>
              <input
                className={inputClass}
                value={drafts.contact.phone}
                onChange={(event) => updateContact({ phone: event.target.value })}
                placeholder="+1 555 000 0000"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <span className={labelClass}>Location</span>
              <input
                className={inputClass}
                value={drafts.contact.location}
                onChange={(event) => updateContact({ location: event.target.value })}
                placeholder="City, Country"
              />
            </div>
          </div>
          <div className="mt-5 space-y-3">
            <p className={labelClass}>Links (LinkedIn, portfolio, GitHub…)</p>
            {drafts.contact.links.map((link, index) => (
              <div key={index} className="flex items-end gap-2.5">
                <div className="grid flex-1 grid-cols-[1fr_2fr] gap-2">
                  <div className="space-y-1.5">
                    <span className={labelClass}>Label</span>
                    <input
                      className={inputClass}
                      value={link.label}
                      onChange={(event) => updateContactLink(index, { label: event.target.value })}
                      placeholder="LinkedIn"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <span className={labelClass}>URL</span>
                    <input
                      className={inputClass}
                      value={link.url}
                      onChange={(event) => updateContactLink(index, { url: event.target.value })}
                      placeholder="https://linkedin.com/in/you"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Remove link"
                  className={removeButtonClass}
                  onClick={() => removeContactLink(index)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          {addEntryButton(
            drafts.contact.links.length ? "Add link" : "Add LinkedIn, GitHub or a portfolio link",
            addContactLink
          )}
        </SectionCard>
      ) : null}

      {/* Skills */}
      {shows("skills") ? (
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
          {drafts.skillCategories.length > 0 ? (
            <div className="mt-5 space-y-4">
              {drafts.skillCategories.map((category, index) => (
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
      ) : null}

      {/* Summary */}
      {shows("summary") ? (
        <SectionCard icon={FileText} title="Summary">
          <div className="relative">
            <textarea
              className={`${inputClass} min-h-[110px] resize-y leading-relaxed md:pb-12`}
              value={drafts.summary}
              readOnly={assist.pending(SUMMARY_KEY)}
              onChange={(event) => commit({ ...drafts, summary: event.target.value })}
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
      ) : null}

      {/* Experience */}
      {shows("experience") ? (
        <SectionCard
          icon={Briefcase}
          title="Experience"
        >
          <div className="space-y-4">
            {drafts.experiences.map((entry, index) => (
              <div key={index} className={`space-y-4 ${entryClass}`}>
                <EntryHeader
                  number={index + 1}
                  title={entry.designation.trim() || "New role"}
                  subtitle={entry.company.trim() ? `at ${entry.company.trim()}` : undefined}
                  removeLabel="Remove role"
                  onRemove={drafts.experiences.length > 1 ? () => removeExperience(index) : undefined}
                />
                <div>
                  <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <span className={labelClass}>Designation</span>
                      <input
                        className={inputClass}
                        value={entry.designation}
                        onChange={(event) =>
                          updateExperience(index, { designation: event.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <span className={labelClass}>Company</span>
                      <input
                        className={inputClass}
                        value={entry.company}
                        onChange={(event) =>
                          updateExperience(index, { company: event.target.value })
                        }
                      />
                    </div>
                    <DurationPicker
                      className="sm:col-span-2"
                      value={entry.duration}
                      onChange={(duration) => updateExperience(index, { duration })}
                      labelClass={labelClass}
                      triggerClass={inputClass}
                    />
                    <div className="space-y-1.5 sm:col-span-2">
                      <span className={labelClass}>Location</span>
                      <input
                        className={inputClass}
                        value={entry.location}
                        onChange={(event) =>
                          updateExperience(index, { location: event.target.value })
                        }
                      />
                    </div>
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
                      onChange={(event) => updateExperience(index, { text: event.target.value })}
                      placeholder="Describe your work here, then tap Rephrase to turn it into sharp, ATS-friendly bullet points."
                    />
                    <AssistButtons
                      assist={assist}
                      field={assistKey("experience", index)}
                      icon={Wand2}
                      label="Rephrase"
                      doneLabel="Rephrased"
                      onRun={() => rephraseExperience(index)}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
          {addEntryButton("Add role", addExperience)}
        </SectionCard>
      ) : null}

      {/* Projects */}
      {shows("projects") ? (
        <SectionCard
          icon={FolderGit2}
          title="Projects"
        >
          <div className="space-y-4">
            {drafts.projects.length === 0 ? (
              <p className="rounded-2xl bg-slate-50 px-4 py-3.5 text-sm text-slate-500">No projects yet. Add one if relevant.</p>
            ) : null}
            {drafts.projects.map((entry, index) => (
              <div key={index} className={`space-y-4 ${entryClass}`}>
                <EntryHeader
                  number={index + 1}
                  title={entry.name.trim() || "New project"}
                  removeLabel="Remove project"
                  onRemove={() => removeProject(index)}
                />
                <div>
                  <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <span className={labelClass}>Project name</span>
                      <input
                        className={inputClass}
                        value={entry.name}
                        onChange={(event) => updateProject(index, { name: event.target.value })}
                        placeholder="Portfolio website"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <span className={labelClass}>Link</span>
                      <input
                        className={inputClass}
                        value={entry.link}
                        onChange={(event) => updateProject(index, { link: event.target.value })}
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
                      onChange={(event) => updateProject(index, { text: event.target.value })}
                      placeholder="Describe the project, then tap Rephrase to turn it into sharp, ATS-friendly bullet points."
                    />
                    <AssistButtons
                      assist={assist}
                      field={assistKey("project", index)}
                      icon={Wand2}
                      label="Rephrase"
                      doneLabel="Rephrased"
                      onRun={() => rephraseProject(index)}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
          {addEntryButton("Add project", addProject)}
        </SectionCard>
      ) : null}

      {/* Education */}
      {shows("education") ? (
        <SectionCard
          icon={GraduationCap}
          title="Education"
        >
          <div className="space-y-4">
            {drafts.educations.map((entry, index) => (
              <div key={index} className={`space-y-4 ${entryClass}`}>
                <EntryHeader
                  number={index + 1}
                  title={entry.qualification.trim() || "New qualification"}
                  subtitle={entry.institution.trim() ? `at ${entry.institution.trim()}` : undefined}
                  removeLabel="Remove education"
                  onRemove={drafts.educations.length > 1 ? () => removeEducation(index) : undefined}
                />
                <div>
                  <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <span className={labelClass}>Qualification</span>
                      <input
                        className={inputClass}
                        value={entry.qualification}
                        onChange={(event) =>
                          updateEducation(index, { qualification: event.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <span className={labelClass}>Institution</span>
                      <input
                        className={inputClass}
                        value={entry.institution}
                        onChange={(event) =>
                          updateEducation(index, { institution: event.target.value })
                        }
                      />
                    </div>
                    <DurationPicker
                      className="sm:col-span-2"
                      value={entry.duration}
                      onChange={(duration) => updateEducation(index, { duration })}
                      labelClass={labelClass}
                      triggerClass={inputClass}
                    />
                    <div className="space-y-1.5 sm:col-span-2">
                      <span className={labelClass}>Location</span>
                      <input
                        className={inputClass}
                        value={entry.location}
                        onChange={(event) =>
                          updateEducation(index, { location: event.target.value })
                        }
                      />
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <span className={labelClass}>Details (one per line, optional)</span>
                  <textarea
                    className={`${inputClass} resize-y leading-relaxed`}
                    rows={2}
                    value={entry.details}
                    onChange={(event) => updateEducation(index, { details: event.target.value })}
                  />
                </div>
              </div>
            ))}
          </div>
          {addEntryButton("Add education", addEducation)}
        </SectionCard>
      ) : null}

      {/* Certifications */}
      {shows("certifications") ? (
        <SectionCard
          icon={Award}
          title="Certifications"
        >
          <div className="space-y-4">
            {drafts.certifications.length === 0 ? (
              <p className="rounded-2xl bg-slate-50 px-4 py-3.5 text-sm text-slate-500">No certifications yet.</p>
            ) : null}
            {drafts.certifications.map((entry, index) => (
              <div key={index} className="flex items-end gap-2.5">
                <div className="grid flex-1 grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <span className={labelClass}>Title</span>
                    <input
                      className={inputClass}
                      value={entry.title}
                      onChange={(event) => updateCertification(index, { title: event.target.value })}
                      placeholder="Google Project Management"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <span className={labelClass}>Link</span>
                    <input
                      className={inputClass}
                      value={entry.link}
                      onChange={(event) => updateCertification(index, { link: event.target.value })}
                      placeholder="https://credential…"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Remove certification"
                  className={removeButtonClass}
                  onClick={() => removeCertification(index)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          {addEntryButton("Add certification", addCertification)}
        </SectionCard>
      ) : null}

      {/* Languages */}
      {shows("languages") ? (
        <SectionCard
          icon={LanguagesIcon}
          title="Languages"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {drafts.languages.length === 0 ? (
              <p className="col-span-full rounded-2xl bg-slate-50 px-4 py-3.5 text-sm text-slate-500">No languages yet.</p>
            ) : null}
            {drafts.languages.map((language, index) => (
              <div key={index} className="flex items-center gap-2">
                <input
                  className={inputClass}
                  value={language}
                  onChange={(event) => updateLanguage(index, event.target.value)}
                  placeholder="English"
                />
                <button
                  type="button"
                  aria-label="Remove language"
                  className={removeButtonClass}
                  onClick={() => removeLanguage(index)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          {addEntryButton("Add language", addLanguage)}
        </SectionCard>
      ) : null}

      {/* Additional sections — awards, publications, speaking, volunteering… */}
      {shows("additional") ? (
        <SectionCard
          icon={Layers}
          title="Additional sections"
        >
          <div className="space-y-4">
            {drafts.additionalSections.length === 0 ? (
              <p className="rounded-2xl bg-slate-50 px-4 py-3.5 text-sm text-slate-500">
                No additional sections (awards, publications, volunteering…) yet.
              </p>
            ) : null}
            {drafts.additionalSections.map((section, index) => (
              <div key={index} className={entryClass}>
                <div className="flex items-end gap-2.5">
                  <div className="flex-1 space-y-1.5">
                    <span className={labelClass}>Section title</span>
                    <input
                      className={inputClass}
                      value={section.title}
                      onChange={(event) =>
                        updateAdditionalSection(index, { title: event.target.value })
                      }
                      placeholder="Awards & Recognition"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Remove section"
                    className={removeButtonClass}
                    onClick={() => removeAdditionalSection(index)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-4 space-y-1.5">
                  <span className={labelClass}>Items (one per line)</span>
                  <textarea
                    className={`${inputClass} min-h-[72px] resize-y leading-relaxed`}
                    value={section.text}
                    onChange={(event) =>
                      updateAdditionalSection(index, { text: event.target.value })
                    }
                    placeholder={"AMA Marketer of the Year — finalist (2024)\nEffie Awards — Silver (2023)"}
                  />
                </div>
              </div>
            ))}
          </div>
          {addEntryButton("Add section", addAdditionalSection)}
        </SectionCard>
      ) : null}
    </div>
  );

  if (!showPreview) return fields;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="max-h-[68vh] overflow-auto pr-1">{fields}</div>
      <div className="max-h-[68vh] overflow-auto rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
      </div>
    </div>
  );
};
