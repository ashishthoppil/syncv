"use client";

import { useMemo, useState, type ReactNode } from "react";
import { toast } from "react-toastify";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AdditionalSectionsCard,
  CertificationsCard,
  EducationCard,
  ExperienceCard,
  LanguagesCard,
  PersonalDetailsCard,
  ProjectsCard,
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

  return (
    <div className="mx-auto max-w-3xl">
      {/* Progress */}
      <div className="mb-6">
        <div className="mb-2 flex items-center justify-between text-xs font-medium text-slate-500">
          <span>
            Step {stepIndex + 1} of {steps.length}
          </span>
          <span>{Math.round(((stepIndex + 1) / steps.length) * 100)}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-slate-900 transition-all"
            style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }}
          />
        </div>
      </div>

      <div className="mb-4">
        <h2 className="text-lg font-semibold text-slate-900">{step.title}</h2>
        <p className="text-sm text-slate-500">{step.description}</p>
      </div>

      <div className="mb-6">{step.render(draft, update, assist, photo)}</div>

      <div className="flex items-center justify-between gap-3">
        <Button
          variant="ghost"
          className="rounded-md"
          onClick={goBack}
          disabled={(stepIndex === 0 && !onCancel) || saving}
        >
          <ArrowLeft className="mr-2 h-4 w-4" /> Back
        </Button>

        <div className="flex items-center gap-2">
          {step.skippable && !isLast ? (
            <Button variant="outline" className="rounded-md" onClick={skip} disabled={saving}>
              Skip
            </Button>
          ) : null}
          {isLast ? (
            <Button
              className="rounded-md"
              onClick={finish}
              disabled={saving || !canAdvance}
            >
              {saving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Check className="mr-2 h-4 w-4" />
              )}
              Finish & save
            </Button>
          ) : (
            <Button
              className={cn("rounded-md", !canAdvance && "opacity-60")}
              onClick={goNext}
              disabled={saving}
            >
              Next <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
