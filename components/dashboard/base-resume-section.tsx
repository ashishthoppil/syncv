"use client";

import { useMemo, useState, useEffect, useCallback, useRef } from "react";
import { toast } from "react-toastify";
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FilePen,
  FileText,
  LayoutGrid,
  Loader2,
  Minus,
  MoreVertical,
  Palette,
  PenLine,
  Plus,
  SaveIcon,
  Star,
  Trash2,
  UploadCloud,
  UserCircle2Icon,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  RESUME_FONT_OPTIONS,
  getResumeTemplateConfig,
  resolveResumeTemplateTheme,
  templateHasDividers,
  templateHasIcons,
  SIDE_MARGIN_RANGE_MM,
  sideMarginMm,
  sidePaddingForMm,
  VERTICAL_MARGIN_RANGE_MM,
} from "@/components/resume-templates/config";
import { TemplateDrawer, templateDrawerHost } from "@/components/dashboard/template-picker";
import type {
  ResumeTemplateId,
  ResumeTemplateThemeOverrides,
} from "@/components/resume-templates/types";
import {
  renderResumeFromData,
  toSlugPart,
} from "@/components/resume-templates/render";
import {
  AdditionalSectionsCard,
  CertificationsCard,
  EducationCard,
  ExperienceCard,
  LanguagesCard,
  PersonalDetailsCard,
  ProjectsCard,
  SectionCardLayout,
  SkillsCard,
  SummaryCard,
  draftToResumeData,
  emptyBaseResumeDraft,
  extractedToDraft,
  stepHasContent,
  useBaseResumeAssist,
  useResumePhotoField,
  type BaseResumeDraft,
  type ExtractedBaseResume,
} from "@/components/dashboard/resume-form";
import { StepTransition, useStepDirection } from "@/components/ui/step-transition";
import { loadLegacyProfilePhotoPath, resolveResumePhotoUrl } from "@/lib/resume-photo";
import {
  createBaseResume,
  deleteBaseResume,
  duplicateBaseResume,
  listBaseResumes,
  setDefaultBaseResume,
  updateBaseResume,
  MAX_BASE_RESUMES,
  type BaseResumeRecord,
} from "@/lib/base-resume";
import { authedFetch } from "@/lib/authed-fetch";
import { downloadBlob } from "@/lib/download-blob";
import {
  SplitDownloadButton,
  type DocFormat,
} from "@/components/dashboard/download-format-menu";
import { ResumeReadyScreen } from "@/components/dashboard/resume-ready-screen";
import { PagedResumePreview } from "@/components/dashboard/paged-resume-preview";

type SectionUser = {
  id?: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
} | null;

// What the editor is bound to. `id: null` means a new, unsaved resume.
type EditorInitial = {
  id: string | null;
  name: string;
  draft: BaseResumeDraft;
  template: ResumeTemplateId;
  overrides?: ResumeTemplateThemeOverrides;
};

const buildPreviewHtml = (rec: {
  draft: BaseResumeDraft;
  template: ResumeTemplateId;
  overrides?: ResumeTemplateThemeOverrides;
  photoUrl?: string;
}) =>
  renderResumeFromData({
    data: draftToResumeData(rec.draft),
    templateId: rec.template,
    candidateName: rec.draft.candidateName.trim() || "Your Name",
    designation: rec.draft.designation,
    photoUrl: rec.photoUrl,
    overrides: rec.overrides,
  });

const downloadPdfFromHtml = async (html: string, fileBase: string) => {
  const response = await fetch("/api/generate-pdf", {
    method: "POST",
    body: JSON.stringify({ html, type: "tailored-cv" }),
  });
  if (!response.ok) throw new Error("Failed to generate PDF.");
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = `${toSlugPart(fileBase || "base")}-resume.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
};

/** A resume as a PDF (through the server) or a Word file (built in the browser). */
const downloadResume = async (
  rec: {
    name: string;
    draft: BaseResumeDraft;
    template: ResumeTemplateId;
    overrides?: ResumeTemplateThemeOverrides;
  },
  format: DocFormat,
  photoUrl?: string
) => {
  const fileBase = rec.draft.candidateName || rec.name;
  if (format === "pdf") {
    await downloadPdfFromHtml(buildPreviewHtml({ ...rec, photoUrl }), fileBase);
    return;
  }
  // Loaded on first use: the Word writer is only needed by people who ask for it.
  const { renderResumeDocx } = await import("@/components/resume-templates/docx");
  const blob = await renderResumeDocx({
    data: draftToResumeData(rec.draft),
    templateId: rec.template,
    candidateName: rec.draft.candidateName.trim() || "Your Name",
    designation: rec.draft.designation,
    photoUrl,
    overrides: rec.overrides,
  });
  downloadBlob(blob, `${toSlugPart(fileBase || "base")}-resume.docx`);
};

// ---------------------------------------------------------------------------
// Editor — the full single-resume editing surface (content + design + preview).
// ---------------------------------------------------------------------------

// One tab per section, so each is a short form rather than one long scroll.
// `required` marks the sections a resume can't do without; an empty one gets a
// dot on its tab.
const EDITOR_TABS = [
  { key: "personal", label: "Personal details", required: stepHasContent.personal },
  { key: "skills", label: "Skills", required: stepHasContent.skills },
  { key: "summary", label: "Summary", required: stepHasContent.summary },
  { key: "experience", label: "Experience" },
  { key: "projects", label: "Projects" },
  { key: "education", label: "Education", required: stepHasContent.education },
  { key: "certifications", label: "Certifications" },
  { key: "languages", label: "Languages" },
  { key: "additional", label: "Extra sections" },
  { key: "style", label: "Style" },
] as const;
type EditorTab = (typeof EDITOR_TABS)[number]["key"];

// Underlined tabs on one line. When they don't all fit, the strip scrolls and
// an arrow with a fade appears on whichever side has more.
const SectionTabs = ({
  active,
  onChange,
  draft,
}: {
  active: EditorTab;
  onChange: (tab: EditorTab) => void;
  draft: BaseResumeDraft;
}) => {
  const stripRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    setMore({
      left: strip.scrollLeft > 2,
      right: strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2,
    });
  }, []);
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [measure]);
  // The chosen tab scrolls fully into view, clear of the arrow and fade that
  // sit over each edge.
  useEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!strip || !tab) return;
    const clearance = 44;
    const left = tab.offsetLeft - clearance;
    const right = tab.offsetLeft + tab.offsetWidth + clearance - strip.clientWidth;
    if (left < strip.scrollLeft) strip.scrollTo({ left, behavior: "smooth" });
    else if (right > strip.scrollLeft) strip.scrollTo({ left: right, behavior: "smooth" });
  }, [active]);
  const nudge = (direction: -1 | 1) =>
    stripRef.current?.scrollBy({ left: direction * 220, behavior: "smooth" });
  const arrow =
    "absolute inset-y-0 z-10 flex w-10 items-center text-slate-500 transition-colors hover:text-slate-900";

  return (
    <div className="relative shrink-0 border-b border-slate-200 bg-white">
      {more.left ? (
        <button
          type="button"
          aria-label="Show earlier sections"
          className={cn(arrow, "left-0 justify-start bg-gradient-to-r from-white from-60% to-transparent pl-2")}
          onClick={() => nudge(-1)}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      ) : null}
      <div
        ref={stripRef}
        role="tablist"
        aria-label="Resume sections"
        onScroll={measure}
        className="no-scrollbar relative flex overflow-x-auto px-2"
      >
        {EDITOR_TABS.map((tab) => {
          const selected = active === tab.key;
          const empty = "required" in tab && !tab.required(draft);
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onChange(tab.key)}
              className={cn(
                "relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 py-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/20",
                selected ? "font-semibold text-slate-900" : "font-medium text-slate-500 hover:text-slate-800"
              )}
            >
              {tab.key === "style" ? <Palette className="h-3.5 w-3.5" /> : null}
              {tab.label}
              {empty ? (
                <>
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                  <span className="sr-only">(required, not filled in)</span>
                </>
              ) : null}
              <span
                aria-hidden
                className={cn(
                  "absolute inset-x-2 -bottom-px h-0.5 rounded-full transition-colors duration-200",
                  selected ? "bg-brand" : "bg-transparent"
                )}
              />
            </button>
          );
        })}
      </div>
      {more.right ? (
        <button
          type="button"
          aria-label="Show more sections"
          className={cn(arrow, "right-0 justify-end bg-gradient-to-l from-white from-60% to-transparent pr-2")}
          onClick={() => nudge(1)}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
};

const BaseResumeEditor = ({
  user,
  initial,
  onBack,
  onSaved,
}: {
  user: SectionUser;
  initial: EditorInitial;
  onBack: () => void;
  onSaved: () => void;
}) => {
  const [recordId, setRecordId] = useState<string | null>(initial.id);
  const [name, setName] = useState(initial.name);
  const [draft, setDraft] = useState<BaseResumeDraft>(initial.draft);
  // Held here so the Content/Design tab switch doesn't re-arm used buttons.
  const assist = useBaseResumeAssist(draft, setDraft);
  const [selectedTemplate, setSelectedTemplate] = useState<ResumeTemplateId>(
    initial.template
  );
  const [templateOverrides, setTemplateOverrides] = useState<
    Record<string, ResumeTemplateThemeOverrides>
  >(initial.overrides ? { [initial.template]: initial.overrides } : {});
  const [editorTab, setEditorTab] = useState<EditorTab>("personal");
  // Tabs slide the way the steps do: from the right moving along the tabs.
  const tabDirection = useStepDirection(EDITOR_TABS.findIndex((tab) => tab.key === editorTab));
  const [previewZoom, setPreviewZoom] = useState(1);
  const [previewOpen, setPreviewOpen] = useState(false);
  // Below lg there's no room for the form and the page side by side, so a
  // switch shows one or the other, as a phone app would.
  const [phoneView, setPhoneView] = useState<"edit" | "preview">("edit");
  // Where the templates panel is open (the page, or a dialog), or null.
  const [templatesHost, setTemplatesHost] = useState<HTMLElement | null>(null);
  const openTemplates = (event: { currentTarget: Element }) =>
    setTemplatesHost(templateDrawerHost(event.currentTarget));
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [parsingResume, setParsingResume] = useState(false);

  const overrides = templateOverrides[selectedTemplate];
  const theme = resolveResumeTemplateTheme(selectedTemplate, overrides);

  const update = (patch: Partial<BaseResumeDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const photo = useResumePhotoField(user?.id, draft, update);

  const previewHtml = useMemo(
    () =>
      buildPreviewHtml({
        draft,
        template: selectedTemplate,
        overrides,
        photoUrl: photo.url,
      }),
    [draft, selectedTemplate, overrides, photo.url]
  );

  const updateOverrides = (patch: ResumeTemplateThemeOverrides) =>
    setTemplateOverrides((current) => ({
      ...current,
      [selectedTemplate]: { ...(current[selectedTemplate] || {}), ...patch },
    }));
  const resetOverrides = () =>
    setTemplateOverrides((current) => {
      const next = { ...current };
      delete next[selectedTemplate];
      return next;
    });

  const handleResumeUpload = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.append("file", file);
    formData.append("extractBaseResume", "true");
    setParsingResume(true);
    try {
      const response = await authedFetch("/api/scan", { method: "POST", body: formData });
      const result = await response.json();
      if (!result.success || !result.baseResume) {
        toast.error(result.message || "Failed to read that resume.");
        return;
      }
      // A file carries no photo or regional details — keep the ones entered here.
      setDraft((current) => ({
        ...extractedToDraft(result.baseResume as ExtractedBaseResume),
        personal: current.personal,
        photo: current.photo,
      }));
      // Every field is new, so every button is available again.
      assist.reset();
      toast.success("Resume extracted. Review each field, then save.");
    } catch (error) {
      console.error(error);
      toast.error("Failed to read that resume.");
    } finally {
      setParsingResume(false);
      event.target.value = "";
    }
  };

  const persist = async () => {
    // Experience (years) is required — it drives the experience-relevance score.
    if (
      !draft.experienceYears.trim() ||
      !Number.isFinite(Number(draft.experienceYears))
    ) {
      setEditorTab("personal");
      setPhoneView("edit");
      toast.error("Please enter your total years of experience (a number).");
      return;
    }
    setSaving(true);
    try {
      const input = {
        name: name.trim() || "Untitled resume",
        draft,
        template: selectedTemplate,
        overrides,
      };
      const record = recordId
        ? await updateBaseResume(user, recordId, input)
        : await createBaseResume(user, input);
      setRecordId(record.id);
      if (!name.trim()) setName(record.name);
      toast.success("Resume saved.");
      onSaved();
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save your resume."
      );
    } finally {
      setSaving(false);
    }
  };

  const download = async (format: DocFormat) => {
    setDownloading(true);
    try {
      await downloadResume(
        { name, draft, template: selectedTemplate, overrides },
        format,
        photo.url || undefined
      );
    } catch (error) {
      console.error(error);
      toast.error(`Unable to download the ${format === "pdf" ? "PDF" : "Word file"} right now.`);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section className="space-y-5 max-lg:space-y-4">
      {/* Phones and tablets: an app-style top row and an Edit / Preview
          switch; Download and Save are pinned to the bottom. */}
      <div className="space-y-3 lg:hidden">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back to Resumes"
            className="-ml-2 shrink-0 rounded-full"
            onClick={onBack}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <input
            aria-label="Resume name"
            className="h-11 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name this resume"
          />
          <label
            title="Upload file"
            className={cn(
              "relative inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 shadow-sm",
              parsingResume && "pointer-events-none opacity-60"
            )}
          >
            {parsingResume ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UploadCloud className="h-4 w-4" />
            )}
            <span className="sr-only">Upload file</span>
            <input
              type="file"
              className="hidden"
              accept=".pdf,.doc,.docx"
              onChange={handleResumeUpload}
              disabled={parsingResume}
            />
          </label>
        </div>
        <div role="tablist" aria-label="Show" className="grid grid-cols-2 rounded-full bg-slate-200/70 p-1">
          {(["edit", "preview"] as const).map((view) => (
            <button
              key={view}
              type="button"
              role="tab"
              aria-selected={phoneView === view}
              onClick={() => setPhoneView(view)}
              className={cn(
                "flex h-9 items-center justify-center gap-1.5 rounded-full text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/30",
                phoneView === view ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
              )}
            >
              {view === "edit" ? <PenLine className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {view === "edit" ? "Edit" : "Preview"}
            </button>
          ))}
        </div>
      </div>

      <div className="hidden flex-wrap items-center justify-between gap-3 lg:flex">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            className="gap-1 rounded-md"
            onClick={onBack}
          >
            <ArrowLeft className="h-4 w-4" /> Resumes
          </Button>
          <input
            className="w-56 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name this resume"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <label
            className={cn(
              "inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50",
              parsingResume && "pointer-events-none opacity-60"
            )}
          >
            {parsingResume ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UploadCloud className="h-4 w-4" />
            )}
            {parsingResume ? "Reading…" : "Upload file"}
            <input
              type="file"
              className="hidden"
              accept=".pdf,.doc,.docx"
              onChange={handleResumeUpload}
              disabled={parsingResume}
            />
          </label>
          <Button variant="outline" className="rounded-md" onClick={() => setPreviewOpen(true)}>
            <Eye className="mr-2 h-4 w-4" /> Preview
          </Button>
          {/* One click is the PDF; the chevron offers Word. */}
          <SplitDownloadButton
            label="Download"
            variant="outline"
            busy={downloading}
            onDownload={download}
          />
          <Button className="rounded-md" onClick={persist} disabled={saving}>
            {saving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <SaveIcon className="mr-2 h-4 w-4" />
            )}
            Save
          </Button>
        </div>
      </div>

      {/* The form a little narrower than the page beside it (46 / 54). */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,23fr)_minmax(0,27fr)]">
        {/* Left: editor */}
        <div
          className={cn(
            "flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_18px_40px_-28px_rgba(15,23,42,0.25)]",
            phoneView === "preview" && "max-lg:hidden"
          )}
        >
          <SectionTabs active={editorTab} onChange={setEditorTab} draft={draft} />

          {/* Its own scroll area only beside the preview; on phones the page
              scrolls, as one, rather than a box inside it. */}
          <div className="flex-1 overflow-x-hidden p-4 sm:p-6 lg:max-h-[72vh] lg:overflow-y-auto">
            {/* The tab says which section this is, so the fields sit straight
                on the panel rather than in a card of their own. */}
            <SectionCardLayout.Provider value="bare">
            <StepTransition key={editorTab} direction={tabDirection} className="space-y-4">
            {editorTab === "personal" ? (
              <PersonalDetailsCard draft={draft} update={update} photo={photo} />
            ) : null}
            {editorTab === "skills" ? (
              <SkillsCard
                value={draft.skillCategories}
                onChange={(next) => update({ skillCategories: next })}
              />
            ) : null}
            {editorTab === "summary" ? (
              <SummaryCard draft={draft} update={update} assist={assist} />
            ) : null}
            {editorTab === "experience" ? (
              <ExperienceCard
                value={draft.experiences}
                onChange={(next) => update({ experiences: next })}
                assist={assist}
              />
            ) : null}
            {editorTab === "projects" ? (
              <ProjectsCard
                value={draft.projects}
                onChange={(next) => update({ projects: next })}
                assist={assist}
              />
            ) : null}
            {editorTab === "education" ? (
              <EducationCard
                value={draft.educations}
                onChange={(next) => update({ educations: next })}
              />
            ) : null}
            {editorTab === "certifications" ? (
              <CertificationsCard
                value={draft.certifications}
                onChange={(next) => update({ certifications: next })}
              />
            ) : null}
            {editorTab === "languages" ? (
              <LanguagesCard
                value={draft.languages}
                onChange={(next) => update({ languages: next })}
              />
            ) : null}
            {editorTab === "additional" ? (
              <AdditionalSectionsCard
                value={draft.additionalSections}
                onChange={(next) => update({ additionalSections: next })}
              />
            ) : null}
            {editorTab === "style" ? (
              <div className="space-y-5">
                <p className="text-sm leading-relaxed text-slate-500">
                  Pick a template with the Template button by the preview. These settings tune the
                  one you&apos;ve picked.
                </p>
                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-slate-900">Customize</p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 rounded-full px-3.5 text-xs"
                      onClick={resetOverrides}
                    >
                      Reset
                    </Button>
                  </div>
                  <div className="mt-4 grid gap-x-4 gap-y-5 sm:grid-cols-2">
                    <label className="block text-[13px] font-medium text-slate-700">
                      Accent
                      <input
                        type="color"
                        className="mt-1.5 h-11 w-full cursor-pointer rounded-xl border border-slate-200 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 md:h-10"
                        value={theme.accent}
                        onChange={(event) => updateOverrides({ accent: event.target.value })}
                      />
                    </label>
                    <label className="block text-[13px] font-medium text-slate-700">
                      Heading color
                      <input
                        type="color"
                        className="mt-1.5 h-11 w-full cursor-pointer rounded-xl border border-slate-200 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 md:h-10"
                        value={theme.headingColor}
                        onChange={(event) =>
                          updateOverrides({ headingColor: event.target.value })
                        }
                      />
                    </label>
                    <label className="block text-[13px] font-medium text-slate-700">
                      Body color
                      <input
                        type="color"
                        className="mt-1.5 h-11 w-full cursor-pointer rounded-xl border border-slate-200 bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 md:h-10"
                        value={theme.bodyColor}
                        onChange={(event) => updateOverrides({ bodyColor: event.target.value })}
                      />
                    </label>
                    <label className="block text-[13px] font-medium text-slate-700">
                      Font
                      <select
                        className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow] hover:border-slate-300 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 md:h-10"
                        value={theme.fontFamily}
                        onChange={(event) => updateOverrides({ fontFamily: event.target.value })}
                      >
                        {RESUME_FONT_OPTIONS.map((font) => (
                          <option key={font} value={font}>
                            {font}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-[13px] font-medium text-slate-700">
                      <span className="flex items-center justify-between gap-3">
                        Base font size
                        <span className="rounded-md bg-white px-1.5 py-0.5 text-xs font-medium tabular-nums text-slate-600 ring-1 ring-slate-200">
                          {theme.baseFontSize}px
                        </span>
                      </span>
                      <input
                        type="range"
                        min={11}
                        max={15}
                        step={1}
                        className="mt-3 w-full cursor-pointer accent-brand"
                        value={theme.baseFontSize}
                        onChange={(event) =>
                          updateOverrides({ baseFontSize: Number(event.target.value) })
                        }
                      />
                    </label>
                    <label className="block text-[13px] font-medium text-slate-700">
                      <span className="flex items-center justify-between gap-3">
                        Line height
                        <span className="rounded-md bg-white px-1.5 py-0.5 text-xs font-medium tabular-nums text-slate-600 ring-1 ring-slate-200">
                          {theme.lineHeight.toFixed(2)}
                        </span>
                      </span>
                      <input
                        type="range"
                        min={1.35}
                        max={1.95}
                        step={0.05}
                        className="mt-3 w-full cursor-pointer accent-brand"
                        value={theme.lineHeight}
                        onChange={(event) =>
                          updateOverrides({ lineHeight: Number(event.target.value) })
                        }
                      />
                    </label>
                    <label className="block text-[13px] font-medium text-slate-700">
                      <span className="flex items-center justify-between gap-3">
                        Side margins
                        <span className="rounded-md bg-white px-1.5 py-0.5 text-xs font-medium tabular-nums text-slate-600 ring-1 ring-slate-200">
                          {sideMarginMm(theme)} mm
                        </span>
                      </span>
                      <input
                        type="range"
                        min={SIDE_MARGIN_RANGE_MM.min}
                        max={SIDE_MARGIN_RANGE_MM.max}
                        step={1}
                        className="mt-3 w-full cursor-pointer accent-brand"
                        value={sideMarginMm(theme)}
                        onChange={(event) =>
                          updateOverrides({ sideMargin: sidePaddingForMm(Number(event.target.value)) })
                        }
                      />
                    </label>
                    <label className="block text-[13px] font-medium text-slate-700">
                      <span className="flex items-center justify-between gap-3">
                        Top &amp; bottom margins
                        <span className="rounded-md bg-white px-1.5 py-0.5 text-xs font-medium tabular-nums text-slate-600 ring-1 ring-slate-200">
                          {theme.verticalMargin} mm
                        </span>
                      </span>
                      <input
                        type="range"
                        min={VERTICAL_MARGIN_RANGE_MM.min}
                        max={VERTICAL_MARGIN_RANGE_MM.max}
                        step={1}
                        className="mt-3 w-full cursor-pointer accent-brand"
                        value={theme.verticalMargin}
                        onChange={(event) =>
                          updateOverrides({ verticalMargin: Number(event.target.value) })
                        }
                      />
                    </label>
                    <label className="block text-[13px] font-medium text-slate-700">
                      <span className="flex items-center justify-between gap-3">
                        Section spacing
                        <span className="rounded-md bg-white px-1.5 py-0.5 text-xs font-medium tabular-nums text-slate-600 ring-1 ring-slate-200">
                          {theme.sectionSpacing}px
                        </span>
                      </span>
                      <input
                        type="range"
                        min={10}
                        max={24}
                        step={1}
                        className="mt-3 w-full cursor-pointer accent-brand"
                        value={theme.sectionSpacing}
                        onChange={(event) =>
                          updateOverrides({ sectionSpacing: Number(event.target.value) })
                        }
                      />
                    </label>
                    {templateHasDividers(selectedTemplate) ? (
                    <label className="relative flex cursor-pointer items-center gap-4 rounded-xl border border-slate-200/80 bg-white px-4 py-3 transition-colors hover:border-slate-300 sm:col-span-2">
                      <input
                        type="checkbox"
                        className="peer sr-only"
                        checked={theme.showDividers !== false}
                        onChange={(event) =>
                          updateOverrides({ showDividers: event.target.checked })
                        }
                      />
                      <span
                        aria-hidden
                        className="relative order-last h-6 w-10 shrink-0 rounded-full bg-slate-200 transition-colors duration-200 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform after:duration-200 peer-checked:bg-brand peer-checked:after:translate-x-4 peer-focus-visible:ring-4 peer-focus-visible:ring-brand/15"
                      />
                      <span className="min-w-0 flex-1 text-sm font-medium text-slate-800">
                        Show dividers
                        <span className="mt-0.5 block text-xs font-normal text-slate-500">
                          The lines under your name and section headings.
                        </span>
                      </span>
                    </label>
                  ) : null}
                  {templateHasIcons(selectedTemplate) ? (
                    <label className="relative flex cursor-pointer items-center gap-4 rounded-xl border border-slate-200/80 bg-white px-4 py-3 transition-colors hover:border-slate-300 sm:col-span-2">
                      <input
                        type="checkbox"
                        className="peer sr-only"
                        checked={theme.showIcons !== false}
                        onChange={(event) => updateOverrides({ showIcons: event.target.checked })}
                      />
                      <span
                        aria-hidden
                        className="relative order-last h-6 w-10 shrink-0 rounded-full bg-slate-200 transition-colors duration-200 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform after:duration-200 peer-checked:bg-brand peer-checked:after:translate-x-4 peer-focus-visible:ring-4 peer-focus-visible:ring-brand/15"
                      />
                      <span className="min-w-0 flex-1 text-sm font-medium text-slate-800">
                        Show icons
                        <span className="mt-0.5 block text-xs font-normal text-slate-500">
                          The small icons beside your email, phone, location and links.
                        </span>
                      </span>
                    </label>
                  ) : null}
                  {getResumeTemplateConfig(selectedTemplate).layout.photo !== "none" ? (
                      <label className="relative flex cursor-pointer items-center gap-4 rounded-xl border border-slate-200/80 bg-white px-4 py-3 transition-colors hover:border-slate-300 sm:col-span-2">
                        <input
                          type="checkbox"
                          className="peer sr-only"
                          checked={theme.showPhoto}
                          onChange={(event) =>
                            updateOverrides({ showPhoto: event.target.checked })
                          }
                        />
                      <span
                        aria-hidden
                        className="relative order-last h-6 w-10 shrink-0 rounded-full bg-slate-200 transition-colors duration-200 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform after:duration-200 peer-checked:bg-brand peer-checked:after:translate-x-4 peer-focus-visible:ring-4 peer-focus-visible:ring-brand/15"
                      />
                        <span className="min-w-0 flex-1 text-sm font-medium text-slate-800">
                          Show photo
                          {!photo.hasPhoto ? (
                            <span className="mt-0.5 block text-xs font-normal text-slate-500">
                              Add one on the Personal details tab.
                            </span>
                          ) : null}
                        </span>
                      </label>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
            </StepTransition>
            </SectionCardLayout.Provider>
          </div>
        </div>

        {/* Right: the page alone. The templates open from a tab on its right
            edge (a button above it on phones) in a panel of their own. */}
        <div
          className={cn(
            "relative lg:sticky lg:top-4 lg:self-start",
            phoneView === "edit" && "max-lg:hidden"
          )}
        >
          <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-100/80">
            <div className="flex shrink-0 items-center justify-between gap-3 px-3 py-2.5 sm:px-4">
              <span className="hidden text-[11px] font-semibold uppercase tracking-wide text-slate-500 lg:inline">
                Preview
              </span>
              <button
                type="button"
                onClick={openTemplates}
                aria-expanded={Boolean(templatesHost)}
                className="inline-flex h-10 min-w-0 items-center gap-2 rounded-full border border-slate-200 bg-white pl-3.5 pr-3 text-sm font-medium text-slate-800 shadow-sm transition-colors hover:border-slate-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/15 lg:hidden"
              >
                <LayoutGrid className="h-4 w-4 shrink-0 text-brand" />
                <span className="truncate">
                  <span className="sr-only">Template: </span>
                  {getResumeTemplateConfig(selectedTemplate).label}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
              </button>
              <div className="flex shrink-0 items-center gap-1.5 text-slate-500">
                <button
                  type="button"
                  aria-label="Zoom out"
                  className="rounded-md border border-slate-300 bg-white p-2.5 hover:bg-slate-50 lg:p-1"
                  onClick={() =>
                    setPreviewZoom((z) => Math.max(0.6, Math.round((z - 0.1) * 10) / 10))
                  }
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-9 text-center text-xs tabular-nums">
                  {Math.round(previewZoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom in"
                  className="rounded-md border border-slate-300 bg-white p-2.5 hover:bg-slate-50 lg:p-1"
                  onClick={() =>
                    setPreviewZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 10) / 10))
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="min-w-0 overflow-x-auto px-3 pb-6 sm:px-6 lg:max-h-[78vh] lg:overflow-auto">
              <PagedResumePreview
                html={previewHtml}
                page={getResumeTemplateConfig(selectedTemplate).layout.page}
                marginY={theme.verticalMargin}
                zoom={previewZoom}
              />
            </div>
          </div>

          {/* Wide screens: a tab sticking out of the preview's right edge,
              towards where the panel slides in from. */}
          <button
            type="button"
            onClick={openTemplates}
            aria-expanded={Boolean(templatesHost)}
            className="group absolute left-full top-16 z-10 hidden -translate-x-px flex-col items-center gap-2 rounded-r-xl bg-slate-900 py-3.5 pl-2 pr-2.5 text-xs font-semibold text-white shadow-[6px_10px_24px_-12px_rgba(15,23,42,0.55)] transition-[padding,background-color] duration-200 hover:bg-brand hover:pr-3.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/25 lg:flex"
          >
            <LayoutGrid className="h-4 w-4" />
            <span className="rotate-180 [writing-mode:vertical-rl]">Template</span>
          </button>
        </div>
      </div>

      {templatesHost ? (
        <TemplateDrawer
          container={templatesHost}
          selected={selectedTemplate}
          onSelect={setSelectedTemplate}
          onClose={() => setTemplatesHost(null)}
        />
      ) : null}

      <div className="flex items-center gap-2 max-lg:app-action-bar lg:hidden">
        <SplitDownloadButton
          label="Download"
          variant="outline"
          busy={downloading}
          onDownload={download}
          className="shrink-0"
        />
        <Button className="min-w-0 flex-1 rounded-md" onClick={persist} disabled={saving}>
          {saving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <SaveIcon className="mr-2 h-4 w-4" />
          )}
          Save
        </Button>
      </div>

      {previewOpen ? (
        <div
          className="fixed inset-0 z-50 !mt-0 flex items-start justify-center overflow-auto bg-black/50 p-4 sm:p-8"
          onClick={() => setPreviewOpen(false)}
        >
          <div
            className="relative w-full max-w-[880px]"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Close preview"
              className="absolute -top-2 right-0 -translate-y-full rounded-md bg-white/90 p-2 text-slate-700 shadow hover:bg-white"
              onClick={() => setPreviewOpen(false)}
            >
              <X className="h-4 w-4" />
            </button>
            <PagedResumePreview
              html={previewHtml}
              page={getResumeTemplateConfig(selectedTemplate).layout.page}
              marginY={theme.verticalMargin}
            />
          </div>
        </div>
      ) : null}
    </section>
  );
};

// ---------------------------------------------------------------------------
// Manager — the table of base resumes with create / duplicate / default / delete.
// ---------------------------------------------------------------------------

const formatDate = (iso: string) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

export const BaseResumeSection = ({
  user,
  openResumeId = null,
  welcome = false,
  onDeepLinkHandled,
  onNavigate,
}: {
  user: SectionUser;
  /** Opens this resume in the editor once the list has loaded. */
  openResumeId?: string | null;
  /** With openResumeId: show the full-screen "your resume is ready" preview instead of the editor. */
  welcome?: boolean;
  /** Called once openResumeId has been acted on, so the link can be cleared. */
  onDeepLinkHandled?: () => void;
  onNavigate?: (section: string) => void;
}) => {
  const [records, setRecords] = useState<BaseResumeRecord[] | null>(null);
  const [editor, setEditor] = useState<EditorInitial | null>(null);
  // The resume the "your resume is ready" screen is showing, and its photo.
  const [welcomeRecord, setWelcomeRecord] = useState<BaseResumeRecord | null>(null);
  const [welcomePhotoUrl, setWelcomePhotoUrl] = useState<string | undefined>(undefined);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  // Fixed-position coords for the open row menu so it isn't clipped by the
  // table's overflow container.
  const [menuPos, setMenuPos] = useState<{ top: number; right: number } | null>(null);

  const openRowMenu = (id: string, event: React.MouseEvent<HTMLButtonElement>) => {
    if (menuId === id) {
      setMenuId(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setMenuPos({ top: rect.bottom + 6, right: window.innerWidth - rect.right });
    setMenuId(id);
  };

  const reload = useCallback(async () => {
    if (!user?.id) {
      setRecords([]);
      return;
    }
    try {
      setRecords(await listBaseResumes(user.id));
    } catch (error) {
      console.error("Failed to load base resumes:", error);
      toast.error("Could not load your resumes.");
      setRecords([]);
    }
  }, [user?.id]);

  useEffect(() => {
    reload();
  }, [reload]);

  const atLimit = (records?.length || 0) >= MAX_BASE_RESUMES;

  const startManual = () => {
    setAddMenuOpen(false);
    const draft = emptyBaseResumeDraft();
    if (user?.email) draft.email = user.email;
    setEditor({ id: null, name: "", draft, template: "bold-modern" });
  };

  const startUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setAddMenuOpen(false);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("extractBaseResume", "true");
    setParsing(true);
    try {
      const response = await authedFetch("/api/scan", { method: "POST", body: formData });
      const data = await response.json();
      if (!data.success || !data.baseResume) {
        toast.error(data.message || "We couldn't read that resume.");
        return;
      }
      const draft = extractedToDraft(data.baseResume as ExtractedBaseResume);
      if (!draft.email && user?.email) draft.email = user.email;
      const fileBase = file.name.replace(/\.[^.]+$/, "");
      setEditor({ id: null, name: fileBase, draft, template: "bold-modern" });
    } catch (error) {
      console.error(error);
      toast.error("We couldn't read that resume.");
    } finally {
      setParsing(false);
      event.target.value = "";
    }
  };

  const openEdit = (rec: BaseResumeRecord) =>
    setEditor({
      id: rec.id,
      name: rec.name,
      draft: rec.draft,
      template: rec.template,
      overrides: rec.overrides,
    });

  // A link straight to one resume. Onboarding sends people here the moment
  // their first one is saved, with `welcome`, to see it before anything else.
  const handledLinkRef = useRef<string | null>(null);
  useEffect(() => {
    if (!openResumeId || !records || handledLinkRef.current === openResumeId) return;
    handledLinkRef.current = openResumeId;
    const rec = records.find((record) => record.id === openResumeId);
    if (rec && welcome) {
      setWelcomeRecord(rec);
    } else if (rec) {
      setEditor({
        id: rec.id,
        name: rec.name,
        draft: rec.draft,
        template: rec.template,
        overrides: rec.overrides,
      });
    }
    onDeepLinkHandled?.();
  }, [openResumeId, records, welcome, onDeepLinkHandled]);

  // A photo added in the step-by-step builder belongs on the preview too.
  const welcomePhoto = welcomeRecord?.draft.photo;
  useEffect(() => {
    let current = true;
    if (!welcomePhoto) {
      setWelcomePhotoUrl(undefined);
      return;
    }
    resolveResumePhotoUrl(welcomePhoto)
      .then((url) => current && setWelcomePhotoUrl(url || undefined))
      .catch(() => current && setWelcomePhotoUrl(undefined));
    return () => {
      current = false;
    };
  }, [welcomePhoto]);

  const welcomeHtml = useMemo(
    () => (welcomeRecord ? buildPreviewHtml({ ...welcomeRecord, photoUrl: welcomePhotoUrl }) : ""),
    [welcomeRecord, welcomePhotoUrl]
  );

  const handleDuplicate = async (rec: BaseResumeRecord) => {
    if (atLimit) {
      toast.info(`You can have at most ${MAX_BASE_RESUMES} resumes.`);
      return;
    }
    setBusyId(rec.id);
    setMenuId(null);
    try {
      const copy = await duplicateBaseResume(user, rec);
      await reload();
      openEdit(copy);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Could not duplicate.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSetDefault = async (rec: BaseResumeRecord) => {
    if (!user?.id) return;
    setBusyId(rec.id);
    setMenuId(null);
    try {
      await setDefaultBaseResume(user.id, rec.id);
      await reload();
      toast.success(`“${rec.name}” is now your default.`);
    } catch (error) {
      console.error(error);
      toast.error("Could not set default.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (rec: BaseResumeRecord) => {
    if (!user?.id) return;
    if (!window.confirm(`Delete “${rec.name}”? This can't be undone.`)) return;
    setBusyId(rec.id);
    setMenuId(null);
    try {
      await deleteBaseResume(user.id, rec.id);
      await reload();
      toast.success("Resume deleted.");
    } catch (error) {
      console.error(error);
      toast.error("Could not delete that resume.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = async (rec: BaseResumeRecord, format: DocFormat) => {
    setBusyId(rec.id);
    setMenuId(null);
    try {
      // Resumes saved before photos lived on the resume fall back to the
      // retired profile-page photo, as the editor and Scan do.
      const photoPath =
        rec.draft.photo ?? (user?.id ? await loadLegacyProfilePhotoPath(user.id) : "");
      const photoUrl = await resolveResumePhotoUrl(photoPath);
      await downloadResume(rec, format, photoUrl || undefined);
    } catch (error) {
      console.error(error);
      toast.error(`Unable to download the ${format === "pdf" ? "PDF" : "Word file"} right now.`);
    } finally {
      setBusyId(null);
    }
  };

  if (editor) {
    return (
      <BaseResumeEditor
        user={user}
        initial={editor}
        onBack={() => {
          setEditor(null);
          reload();
        }}
        onSaved={reload}
      />
    );
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 sm:items-center">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
            <UserCircle2Icon className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Resumes</h1>
            <p className="text-sm text-slate-500">
              Keep up to {MAX_BASE_RESUMES} master resumes. Scans are tailored from the one
              you pick. Your default is used unless you choose another.
            </p>
          </div>
        </div>

        {/* `ml-auto` pins the button to the right edge once the header wraps on
            a phone. Without it the button starts the wrapped line at the left,
            and the right-anchored menu below hangs off the side of the screen. */}
        <div className="relative ml-auto sm:ml-0">
          <Button
            className="rounded-md"
            onClick={() => setAddMenuOpen((open) => !open)}
            disabled={atLimit || parsing}
            title={atLimit ? `Limit of ${MAX_BASE_RESUMES} reached` : undefined}
          >
            {parsing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Plus className="mr-2 h-4 w-4" />
            )}
            Add resume
          </Button>
          {addMenuOpen && !atLimit ? (
            <>
              <div
                className="fixed inset-0 z-10"
                onClick={() => setAddMenuOpen(false)}
              />
              {/* max-w is a second belt: even anchored correctly, a fixed 14rem
                  menu can't be allowed to outgrow a narrow viewport. */}
              <div className="absolute right-0 z-20 mt-2 w-56 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">
                  <UploadCloud className="h-4 w-4 text-slate-500" />
                  <span>
                    Upload a resume
                    <span className="block text-[11px] text-slate-400">
                      Extract from PDF / DOC
                    </span>
                  </span>
                  <input
                    type="file"
                    className="hidden"
                    accept=".pdf,.doc,.docx"
                    onChange={startUpload}
                  />
                </label>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                  onClick={startManual}
                >
                  <FileText className="h-4 w-4 text-slate-500" />
                  <span>
                    Start from scratch
                    <span className="block text-[11px] text-slate-400">
                      Fill in the details
                    </span>
                  </span>
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>

      {atLimit ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
          You&apos;ve reached the limit of {MAX_BASE_RESUMES} resumes. Delete one to add
          another.
        </p>
      ) : null}

      {records === null ? (
        <div className="flex min-h-[30vh] items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        </div>
      ) : records.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-10 text-center">
          <p className="text-sm font-medium text-slate-700">No resumes yet</p>
          <p className="mt-1 text-sm text-slate-500">
            Add your first one — upload a file or build it from scratch.
          </p>
          <Button className="mt-4 rounded-md" onClick={startManual}>
            <Plus className="mr-2 h-4 w-4" /> Create a resume
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="hidden px-4 py-3 sm:table-cell">Owner</th>
                  <th className="hidden px-4 py-3 md:table-cell">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((rec, rowIndex) => (
                  <tr
                    key={rec.id}
                    // The first row is where the first-run tour starts.
                    data-tour={rowIndex === 0 ? "first-base-resume" : undefined}
                    className="group hover:bg-slate-50/60"
                  >
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => openEdit(rec)}
                        className="flex items-center gap-2 text-left font-medium text-slate-900 hover:underline"
                      >
                        {rec.name}
                        {rec.isDefault ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <Star className="h-3 w-3 fill-emerald-500 text-emerald-500" />
                            Default
                          </span>
                        ) : null}
                      </button>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {rec.draft.designation || "No title"}
                      </p>
                    </td>
                    <td className="hidden px-4 py-3 text-slate-600 sm:table-cell">
                      {rec.draft.candidateName || "—"}
                    </td>
                    <td className="hidden px-4 py-3 text-slate-500 md:table-cell">
                      {formatDate(rec.updatedAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          className="rounded-md"
                          onClick={() => openEdit(rec)}
                        >
                          Edit
                        </Button>
                        <div className="relative">
                          <button
                            type="button"
                            aria-label="More actions"
                            className="rounded-md p-2.5 text-slate-500 hover:bg-slate-100 md:p-1.5"
                            onClick={(event) => openRowMenu(rec.id, event)}
                            disabled={busyId === rec.id}
                          >
                            {busyId === rec.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <MoreVertical className="h-4 w-4" />
                            )}
                          </button>
                          {menuId === rec.id && menuPos ? (
                            <>
                              <div
                                className="fixed inset-0 z-40"
                                onClick={() => setMenuId(null)}
                              />
                              <div
                                className="fixed z-50 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl"
                                style={{ top: menuPos.top, right: menuPos.right }}
                              >
                                {!rec.isDefault ? (
                                  <button
                                    type="button"
                                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                                    onClick={() => handleSetDefault(rec)}
                                  >
                                    <Star className="h-4 w-4 text-slate-500" /> Set as default
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                  onClick={() => handleDuplicate(rec)}
                                  disabled={atLimit}
                                >
                                  <Copy className="h-4 w-4 text-slate-500" /> Duplicate
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                                  onClick={() => handleDownload(rec, "pdf")}
                                >
                                  <Download className="h-4 w-4 text-slate-500" /> Download PDF
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                                  onClick={() => handleDownload(rec, "docx")}
                                >
                                  <FilePen className="h-4 w-4 text-slate-500" /> Download Word
                                </button>
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-rose-600 hover:bg-rose-50"
                                  onClick={() => handleDelete(rec)}
                                >
                                  <Trash2 className="h-4 w-4" /> Delete
                                </button>
                              </div>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {welcomeRecord ? (
        <ResumeReadyScreen
          user={user}
          record={welcomeRecord}
          html={welcomeHtml}
          onLooksGood={() => {
            setWelcomeRecord(null);
            onNavigate?.("scan");
          }}
          onSaved={(saved) => {
            setWelcomeRecord(saved);
            reload();
          }}
          // Shown at once; saved in the background. A template's colour and font
          // tweaks belong to that template, so a new one starts from its own.
          onTemplateChange={(template) => {
            const next = { ...welcomeRecord, template, overrides: undefined };
            setWelcomeRecord(next);
            updateBaseResume(user, next.id, {
              name: next.name,
              draft: next.draft,
              template,
            })
              .then(reload)
              .catch((error) => {
                console.error(error);
                toast.error("Couldn't save that template. Try again.");
              });
          }}
          onClose={() => setWelcomeRecord(null)}
        />
      ) : null}
    </section>
  );
};
