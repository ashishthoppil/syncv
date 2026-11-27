"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "react-toastify";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { StepTransition, useStepDirection } from "@/components/ui/step-transition";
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
  stepHasContent,
  useBaseResumeAssist,
  useResumePhotoField,
  type BaseResumeDraft,
  type ResumePhotoField,
} from "@/components/dashboard/resume-form";
import type { Assist } from "@/components/dashboard/cv-assist";
import {
  createBaseResume,
  DEFAULT_BASE_RESUME_NAME,
  updateBaseResume,
  type BaseResumeRecord,
} from "@/lib/base-resume";
import type {
  ResumeTemplateId,
  ResumeTemplateThemeOverrides,
} from "@/components/resume-templates/types";

type WizardUser = { id?: string; email?: string } | null;

type Step = {
  key: string;
  title: string;
  description: string;
  render: (
    draft: BaseResumeDraft,
    update: (patch: Partial<BaseResumeDraft>) => void,
    assist: Assist,
    photo: ResumePhotoField
  ) => ReactNode;
  // A required step blocks Next until satisfied. A skippable step shows Skip.
  isComplete?: (draft: BaseResumeDraft) => boolean;
  skippable?: boolean;
};

const STEPS: Step[] = [
  {
    key: "personal",
    title: "Personal & contact",
    description: "Your name, title, contact details, and profile links.",
    render: (draft, update, _assist, photo) => (
      <PersonalDetailsCard draft={draft} update={update} photo={photo} />
    ),
    isComplete: stepHasContent.personal,
  },
  {
    key: "skills",
    title: "Skills",
    description: "Add your skills — each is sorted into a category.",
    render: (draft, update) => (
      <SkillsCard
        value={draft.skillCategories}
        onChange={(next) => update({ skillCategories: next })}
      />
    ),
    isComplete: stepHasContent.skills,
  },
  {
    key: "experience",
    title: "Work experience",
    description: "Your roles and what you did. You can skip this if it doesn't apply.",
    render: (draft, update, assist) => (
      <ExperienceCard
        value={draft.experiences}
        onChange={(next) => update({ experiences: next })}
        assist={assist}
      />
    ),
    skippable: true,
  },
  // After skills and experience: the summary is written from them, and
  // Generate needs both to work from.
  {
    key: "summary",
    title: "Professional summary",
    description:
      "A short summary of who you are. Write your own, or generate one from the skills and experience you just added.",
    render: (draft, update, assist) => (
      <SummaryCard draft={draft} update={update} assist={assist} />
    ),
    isComplete: stepHasContent.summary,
  },
  {
    key: "projects",
    title: "Projects",
    description: "Notable projects. Optional — skip if you have none.",
    render: (draft, update, assist) => (
      <ProjectsCard
        value={draft.projects}
        onChange={(next) => update({ projects: next })}
        assist={assist}
      />
    ),
    skippable: true,
  },
  {
    key: "education",
    title: "Education",
    description: "Your degrees and qualifications.",
    render: (draft, update) => (
      <EducationCard
        value={draft.educations}
        onChange={(next) => update({ educations: next })}
      />
    ),
    isComplete: stepHasContent.education,
  },
  {
    key: "certifications",
    title: "Certifications",
    description: "Optional — add any certifications or licenses.",
    render: (draft, update) => (
      <CertificationsCard
        value={draft.certifications}
        onChange={(next) => update({ certifications: next })}
      />
    ),
    skippable: true,
  },
  {
    key: "languages",
    title: "Languages",
    description: "Optional — languages you speak or write.",
    render: (draft, update) => (
      <LanguagesCard value={draft.languages} onChange={(next) => update({ languages: next })} />
    ),
    skippable: true,
  },
  {
    key: "additional",
    title: "Additional sections",
    description: "Rename and edit any extra sections found in your resume.",
    render: (draft, update) => (
      <AdditionalSectionsCard
        value={draft.additionalSections}
        onChange={(next) => update({ additionalSections: next })}
      />
    ),
    skippable: true,
  },
];

/**
 * Whether a section has anything in it, for the tick beside it in the list of
 * sections. Required sections use their own completeness rule.
 */
const hasContent: Record<string, (draft: BaseResumeDraft) => boolean> = {
  experience: (draft) =>
    draft.experiences.some((entry) => entry.designation.trim() || entry.company.trim() || entry.text.trim()),
  projects: (draft) => draft.projects.some((entry) => entry.name.trim() || entry.text.trim()),
  certifications: (draft) => draft.certifications.some((entry) => entry.title.trim()),
  languages: (draft) => draft.languages.some((language) => language.trim()),
  additional: (draft) => draft.additionalSections.some((section) => section.title.trim()),
};
const isFilled = (step: Step, draft: BaseResumeDraft) =>
  step.isComplete ? step.isComplete(draft) : Boolean(hasContent[step.key]?.(draft));

/** What building from scratch involves, for the screen that offers it. */
export const WIZARD_SECTION_COUNTS = {
  required: STEPS.filter((step) => !step.skippable).length,
  optional: STEPS.filter((step) => step.skippable).length,
};

type BaseResumeWizardProps = {
  user: WizardUser;
  initialDraft: BaseResumeDraft;
  mode: "upload" | "manual";
  /** A resume that is already saved: finishing updates it instead of adding one. */
  existing?: {
    id: string;
    name: string;
    template: ResumeTemplateId;
    overrides?: ResumeTemplateThemeOverrides;
  };
  /** Shown as Back on the first step, for a wizard opened from somewhere to return to. */
  onCancel?: () => void;
  /** The step to open on (a step key, e.g. "summary"); the first by default. */
  initialStepKey?: string;
  /** Called with the saved resume. */
  onComplete: (record: BaseResumeRecord) => void;
};

export const BaseResumeWizard = ({
  user,
  initialDraft,
  mode,
  existing,
  onCancel,
  initialStepKey,
  onComplete,
}: BaseResumeWizardProps) => {
  const [draft, setDraft] = useState<BaseResumeDraft>(initialDraft);
  // Lives here, not in the step cards, so a used Rephrase / Generate button
  // stays used when the user steps away and comes back.
  const assist = useBaseResumeAssist(draft, setDraft);
  const [stepIndex, setStepIndex] = useState(() =>
    Math.max(
      0,
      STEPS.filter(
        (step) =>
          step.key !== "additional" ||
          mode === "upload" ||
          initialDraft.additionalSections.length > 0
      ).findIndex((step) => step.key === initialStepKey)
    )
  );
  const [saving, setSaving] = useState(false);
  const direction = useStepDirection(stepIndex);
  // How far Next and Skip have got: sections up to here can be revisited from
  // the list. Editing a saved resume, every section can.
  const [furthest, setFurthest] = useState(stepIndex);
  useEffect(() => setFurthest((current) => Math.max(current, stepIndex)), [stepIndex]);
  const canOpen = (index: number) => Boolean(existing) || index <= furthest;

  // A new step starts at its top. Next sits at the bottom of a long step (and
  // stays pinned there on phones), so without this the next step would open
  // part-way down.
  const rootRef = useRef<HTMLDivElement>(null);
  const shownStepRef = useRef(stepIndex);
  useEffect(() => {
    if (shownStepRef.current === stepIndex) return;
    shownStepRef.current = stepIndex;
    const root = rootRef.current;
    if (root && root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: "start" });
  }, [stepIndex]);

  const update = (patch: Partial<BaseResumeDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  const photo = useResumePhotoField(user?.id, draft, update);

  // Only show the "Additional sections" step in the manual path if the user
  // actually added one — the upload path always shows it so extracted sections
  // can be reviewed and renamed.
  const steps = useMemo(
    () =>
      STEPS.filter(
        (step) =>
          step.key !== "additional" ||
          mode === "upload" ||
          draft.additionalSections.length > 0
      ),
    [mode, draft.additionalSections.length]
  );

  const step = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;
  const canAdvance = step.isComplete ? step.isComplete(draft) : true;

  const goNext = () => {
    if (!canAdvance) {
      toast.info("Please complete this section before continuing.");
      return;
    }
    if (!isLast) setStepIndex((i) => i + 1);
  };
  const goBack = () => {
    if (stepIndex === 0) onCancel?.();
    else setStepIndex((i) => i - 1);
  };
  const skip = () => {
    if (!isLast) setStepIndex((i) => i + 1);
  };

  const finish = async () => {
    // Enforce every mandatory step, not just the current one.
    const incomplete = steps.find((s) => s.isComplete && !s.isComplete(draft));
    if (incomplete) {
      const idx = steps.findIndex((s) => s.key === incomplete.key);
      setStepIndex(idx);
      toast.info(`Please complete "${incomplete.title}" before finishing.`);
      return;
    }
    setSaving(true);
    try {
      const record = existing
        ? await updateBaseResume(user, existing.id, {
            name: existing.name,
            draft,
            template: existing.template,
            overrides: existing.overrides,
          })
        : await createBaseResume(user, {
            name: DEFAULT_BASE_RESUME_NAME,
            draft,
            template: "bold-modern",
            isDefault: true,
          });
      toast.success(existing ? "Changes saved." : "Resume saved.");
      onComplete(record);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Failed to save your resume.";
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const footerButton = "h-11 rounded-full px-5 md:h-10";

  return (
    <div
      ref={rootRef}
      className="mx-auto w-full max-w-5xl scroll-mt-4 lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)] lg:items-start lg:gap-8"
    >
      {/* Wide screens: every section, ticked off as it's filled in. */}
      <nav aria-label="Resume sections" className="hidden lg:sticky lg:top-6 lg:block">
        <ol className="space-y-0.5">
          {steps.map((item, index) => {
            const current = index === stepIndex;
            const filled = isFilled(item, draft);
            const openable = canOpen(index) && !current && !saving;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => setStepIndex(index)}
                  disabled={!openable}
                  aria-current={current ? "step" : undefined}
                  className={cn(
                    "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/10",
                    current
                      ? "bg-white font-semibold text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06),0_8px_20px_-14px_rgba(15,23,42,0.3)] ring-1 ring-slate-200/80"
                      : openable
                        ? "text-slate-600 hover:bg-white/70 hover:text-slate-900"
                        : "cursor-default text-slate-400"
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums transition-colors duration-300",
                      current
                        ? "bg-brand text-white ring-4 ring-brand/15"
                        : filled
                          ? "bg-brand/10 text-brand"
                          : "border border-slate-300 bg-white text-slate-500"
                    )}
                  >
                    {filled && !current ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : index + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  {item.skippable ? (
                    <span className="shrink-0 text-[11px] font-normal text-slate-400">Optional</span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="min-w-0">
        {/* Phones and tablets: one bar per section. */}
        <div
          aria-hidden
          className="mb-5 flex gap-1 lg:hidden"
        >
          {steps.map((item, index) => (
            <span
              key={item.key}
              className={cn(
                "h-1.5 flex-1 rounded-full transition-colors duration-500",
                index < stepIndex ? "bg-brand" : index === stepIndex ? "bg-brand/50" : "bg-slate-200"
              )}
            />
          ))}
        </div>

        <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_24px_48px_-28px_rgba(15,23,42,0.25)] max-sm:-mx-4 max-sm:rounded-none max-sm:border-x-0 max-sm:px-4 sm:p-8">
          {/* Each section slides in from the side it's coming from. */}
          <StepTransition key={step.key} direction={direction}>
            <div className="mb-7">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand">
                Step {stepIndex + 1} of {steps.length}
                {step.skippable ? <span className="text-slate-400"> · Optional</span> : null}
              </p>
              <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
                {step.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{step.description}</p>
            </div>
            <SectionCardLayout.Provider value="bare">
              {step.render(draft, update, assist, photo)}
            </SectionCardLayout.Provider>
          </StepTransition>

          {/* Pinned to the bottom on phones, like an app's action bar. */}
          <div className="flex items-center justify-between gap-3 max-sm:app-action-bar max-sm:mt-6 sm:mt-8 sm:border-t sm:border-slate-100 sm:pt-6">
            <Button
              variant="ghost"
              className={cn(footerButton, "-ml-2 px-4 text-slate-600")}
              onClick={goBack}
              disabled={(stepIndex === 0 && !onCancel) || saving}
            >
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Back
            </Button>

            <div className="flex items-center gap-2">
              {step.skippable && !isLast ? (
                <Button variant="outline" className={footerButton} onClick={skip} disabled={saving}>
                  Skip
                </Button>
              ) : null}
              {isLast ? (
                <Button className={footerButton} onClick={finish} disabled={saving || !canAdvance}>
                  {saving ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="mr-2 h-4 w-4" />
                  )}
                  Finish & save
                </Button>
              ) : (
                <Button
                  className={cn(footerButton, !canAdvance && "opacity-60")}
                  onClick={goNext}
                  disabled={saving}
                >
                  Next <ArrowRight className="ml-1.5 h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
