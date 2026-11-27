"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowLeft, ArrowRight, FileUp, Loader2, PenLine, UploadCloud } from "lucide-react";
import { toast } from "react-toastify";
import { track } from "@vercel/analytics";
import { Logo } from "@/components/navbar/logo";
import {
  BaseResumeWizard,
  WIZARD_SECTION_COUNTS,
} from "@/components/onboarding/base-resume-wizard";
import {
  GoalPicker,
  destinationForGoals,
  parseStoredGoals,
} from "@/components/onboarding/goal-picker";
import { FieldPicker, parseStoredFields } from "@/components/onboarding/field-picker";
import { startProductTour } from "@/components/onboarding/product-tour";
import {
  emptyBaseResumeDraft,
  extractedToDraft,
} from "@/components/dashboard/resume-form";
import { authedFetch } from "@/lib/authed-fetch";
import { countBaseResumes, createBaseResume } from "@/lib/base-resume";
import { cn } from "@/lib/utils";
import { StepTransition, useStepDirection } from "@/components/ui/step-transition";
import { choiceCardClass, choiceIconClass } from "@/components/onboarding/choice-styles";

// Three questions: what they need help with, their field, and whether they
// already have a resume. Uploading one is the last screen of the third.
const STEP_LABELS = ["Your goals", "Your field", "Your resume"];

// Screens in order, so a move between them slides the right way.
const STAGE_ORDER = { goals: 0, fields: 1, resume: 2, upload: 3, wizard: 3 };

// A soft wash of the brand colour behind the top of every screen.
const Backdrop = () => (
  <div
    aria-hidden
    className="pointer-events-none absolute inset-x-0 top-0 h-[30rem] bg-[radial-gradient(55%_65%_at_50%_0%,rgba(109,40,217,0.11),transparent_72%)]"
  />
);

const StepShell = ({ step, stage, direction, title, subtitle, wide = false, children }) => (
  // overflow-x-clip: a screen sliding in from the side mustn't widen the page.
  <main className="relative min-h-screen overflow-x-clip bg-slate-50 px-4 pb-[max(3rem,env(safe-area-inset-bottom))] pt-[calc(2rem+env(safe-area-inset-top))] sm:pt-12">
    <Backdrop />
    <div className={cn("relative mx-auto", wide ? "max-w-4xl" : "max-w-3xl")}>
      <div className="flex justify-center">
        <Logo />
      </div>
      <ol aria-label={`Setup, step ${step} of ${STEP_LABELS.length}`} className="mx-auto mt-8 flex max-w-sm gap-2">
        {STEP_LABELS.map((label, index) => {
          const reached = index < step;
          return (
            <li
              key={label}
              aria-current={index + 1 === step ? "step" : undefined}
              className="flex flex-1 flex-col items-center gap-2"
            >
              <span className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <span
                  className={cn(
                    "block h-full rounded-full bg-brand transition-[width] duration-700 ease-out",
                    reached ? "w-full" : "w-0"
                  )}
                />
              </span>
              <span
                className={cn(
                  "text-[11px] font-medium transition-colors duration-300 sm:text-xs",
                  reached ? "text-slate-800" : "text-slate-400"
                )}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
      {/* Each screen slides in from the side it's coming from. */}
      <StepTransition key={stage} direction={direction}>
        <div className="mb-8 mt-9 text-center sm:mb-10 sm:mt-10">
          <h1 className="text-[1.7rem] font-semibold leading-tight tracking-tight text-slate-900 sm:text-4xl">
            {title}
          </h1>
          {subtitle ? (
            <p className="mx-auto mt-3 max-w-lg text-[15px] leading-relaxed text-slate-600 sm:text-base">
              {subtitle}
            </p>
          ) : null}
        </div>
        {children}
      </StepTransition>
    </div>
  </main>
);

const BackButton = ({ onClick, disabled }) => (
  <Button
    variant="ghost"
    className="-ml-2 rounded-full px-3 text-slate-600"
    onClick={onClick}
    disabled={disabled}
  >
    <ArrowLeft className="h-4 w-4" />
    Back
  </Button>
);

export default function OnboardingPage() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  // "goals" | "fields" | "resume" | "upload" | "wizard"
  const [stage, setStage] = useState("goals");
  const direction = useStepDirection(STAGE_ORDER[stage] ?? 0);
  const [goals, setGoals] = useState([]);
  const [fields, setFields] = useState([]);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(null);
  const [resumeName, setResumeName] = useState("");
  // Read when the upload finishes, so a name typed while the file was being
  // read is the one that gets saved.
  const resumeNameRef = useRef("");
  // "idle" | "reading" | "saving"
  const [uploadPhase, setUploadPhase] = useState("idle");
  // A file is being dragged over the upload area.
  const [dragging, setDragging] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const ensureSession = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        router.replace("/login");
        return;
      }
      setUser(session.user);
      // Someone coming back through the welcome email has answered already.
      setGoals(parseStoredGoals(session.user.user_metadata?.onboarding_goals));
      setFields(parseStoredFields(session.user.user_metadata?.onboarding_fields));
      setLoading(false);
    };
    ensureSession();
  }, [router]);

  const goTo = (next) => {
    setStage(next);
    window.scrollTo({ top: 0 });
  };

  // Where someone goes when they're done, or skip the resume: Remote Jobs for
  // a user who only came for the jobs board, Scan for everyone else.
  const finishPath = () =>
    destinationForGoals(goals) === "remote-jobs" ? "/scan?section=remote-jobs" : "/scan";

  // Remembered on the account for later screens. Not worth blocking anyone
  // over: a failed save still lets them carry on.
  const saveAnswers = async (data) => {
    try {
      const { error } = await supabase.auth.updateUser({ data });
      if (error) throw error;
    } catch (error) {
      console.warn("Failed to save onboarding answers.", error);
    }
  };

  const handleGoals = async (chosen) => {
    setGoals(chosen);
    setSaving(true);
    track("onboarding_goals_selected", { goals: chosen.join(",") });
    await saveAnswers({ onboarding_goals: chosen, onboarding_goals_at: new Date().toISOString() });
    setSaving(false);
    goTo("fields");
  };

  const handleFields = async (chosen) => {
    setFields(chosen);
    setSaving(true);
    track("onboarding_fields_selected", { fields: chosen.join(",") });
    await saveAnswers({ onboarding_fields: chosen, onboarding_fields_at: new Date().toISOString() });
    // The welcome email links back here, so a returning user may already
    // have a resume; adding another would only duplicate it.
    const existing = await countBaseResumes(user.id).catch(() => 0);
    if (existing > 0) {
      router.push(finishPath());
      return;
    }
    setSaving(false);
    goTo("resume");
  };

  // The resume is saved: open it in Resumes, where a preview of it is the
  // first thing they see. The tour waits for them on Scan.
  const openSavedResume = (record) => {
    startProductTour(user?.id);
    router.push(`/scan?section=base-resume&resume=${record.id}&welcome=1`);
  };

  const startManual = () => {
    track("onboarding_resume_choice", { choice: "scratch" });
    const empty = emptyBaseResumeDraft();
    if (user?.email) empty.email = user.email;
    setDraft(empty);
    goTo("wizard");
  };

  const skipResume = () => {
    track("onboarding_resume_choice", { choice: "skip" });
    router.push(finishPath());
  };

  const updateResumeName = (value) => {
    resumeNameRef.current = value;
    setResumeName(value);
  };

  const uploadResume = async (file) => {
    // The file picker filters by type; a dropped file arrives unchecked.
    if (!/\.(pdf|docx?)$/i.test(file.name)) {
      toast.error("Please use a PDF, DOC, or DOCX file.");
      return;
    }
    const fileName = file.name
      .replace(/\.[^.]+$/, "")
      .replace(/[_]+/g, " ")
      .trim();
    if (!resumeNameRef.current.trim()) updateResumeName(fileName);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("extractBaseResume", "true");
    setUploadPhase("reading");
    try {
      const response = await authedFetch("/api/scan", { method: "POST", body: formData });
      const data = await response.json();
      if (!data.success || !data.baseResume) {
        toast.error(data.message || "We couldn't read that resume. Try another file.");
        setUploadPhase("idle");
        return;
      }
      const extracted = extractedToDraft(data.baseResume);
      if (!extracted.email && user?.email) extracted.email = user.email;
      setUploadPhase("saving");
      const record = await createBaseResume(user, {
        name: resumeNameRef.current.trim() || fileName || "My resume",
        draft: extracted,
        template: "bold-modern",
        isDefault: true,
      });
      track("onboarding_resume_choice", { choice: "upload" });
      openSavedResume(record);
    } catch (error) {
      console.error(error);
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : "We couldn't read that resume. Try another file."
      );
      setUploadPhase("idle");
    }
  };

  const busyUploading = uploadPhase !== "idle";

  const handleFileInput = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) uploadResume(file);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file && !busyUploading) uploadResume(file);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-6 w-6 animate-spin text-slate-500" />
      </div>
    );
  }

  if (stage === "goals") {
    return (
      <StepShell
        stage={stage}
        direction={direction}
        step={1}
        title="What do you need help with?"
        subtitle="Choose all that apply, and we'll set things up around them."
      >
        <GoalPicker initialGoals={goals} busy={saving} onContinue={handleGoals} />
      </StepShell>
    );
  }

  if (stage === "fields") {
    return (
      <StepShell
        stage={stage}
        direction={direction}
        step={2}
        wide
        title="What field do you work in?"
        subtitle="Pick all that fit, including any you're moving into."
      >
        <FieldPicker
          initialFields={fields}
          busy={saving}
          onBack={() => goTo("goals")}
          onContinue={handleFields}
        />
      </StepShell>
    );
  }

  if (stage === "wizard" && draft) {
    return (
      <main className="relative min-h-screen overflow-x-clip bg-slate-50 px-4 pb-10 pt-[calc(2rem+env(safe-area-inset-top))] sm:pt-12">
        <Backdrop />
        <div className="relative mx-auto max-w-5xl">
          <StepTransition direction={direction} className="mb-8 text-center sm:mb-10">
            <div className="flex justify-center">
              <Logo />
            </div>
            <h1 className="mt-8 text-[1.7rem] font-semibold leading-tight tracking-tight text-slate-900 sm:text-4xl">
              Build your resume
            </h1>
            <p className="mx-auto mt-3 max-w-lg text-[15px] leading-relaxed text-slate-600 sm:text-base">
              Fill in each section. Once it&apos;s saved, you can tailor it to any job.
            </p>
          </StepTransition>
          <BaseResumeWizard
            user={user}
            initialDraft={draft}
            mode="manual"
            onComplete={openSavedResume}
          />
        </div>
      </main>
    );
  }

  if (stage === "upload") {
    return (
      <StepShell
        stage={stage}
        direction={direction}
        step={3}
        title="Upload your resume"
        subtitle="Give it a name, then add the file. We'll show you the result straight away."
      >
        <div className="mx-auto max-w-xl">
          <BackButton onClick={() => goTo("resume")} disabled={busyUploading} />
          <section className="mt-3 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_24px_48px_-28px_rgba(15,23,42,0.25)] sm:p-8">
            <label htmlFor="resume-name" className="block text-[13px] font-medium text-slate-700">
              Resume name
            </label>
            <Input
              id="resume-name"
              className="mt-2 h-12 rounded-xl border-slate-200 px-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow] hover:border-slate-300 focus-visible:border-brand focus-visible:ring-4 focus-visible:ring-brand/10 md:h-11"
              value={resumeName}
              onChange={(event) => updateResumeName(event.target.value)}
              placeholder="e.g. Product Designer 2026"
              maxLength={80}
              autoComplete="off"
              disabled={uploadPhase === "saving"}
            />
            <p className="mt-2 text-xs text-slate-500">
              Only you see this. It helps once you keep a few versions for different roles.
            </p>

            <label
              onDragOver={(event) => {
                event.preventDefault();
                if (!busyUploading) setDragging(true);
              }}
              onDragLeave={(event) => {
                // Leaving for one of its own children isn't leaving.
                if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
              }}
              onDrop={handleDrop}
              className={cn(
                "group mt-6 flex min-h-[12.5rem] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors duration-200 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand/15",
                dragging
                  ? "border-brand bg-brand/[0.06]"
                  : "border-slate-200 bg-slate-50/60 hover:border-brand/40 hover:bg-brand/[0.03]",
                busyUploading && "pointer-events-none"
              )}
            >
              <span
                className={cn(
                  "mb-1 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand to-violet-500 text-white shadow-[0_12px_24px_-10px_rgba(109,40,217,0.7)] transition-transform duration-300 group-hover:-translate-y-0.5 motion-reduce:transition-none",
                  dragging && "-translate-y-1 scale-105"
                )}
              >
                {busyUploading ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : (
                  <UploadCloud className="h-6 w-6" />
                )}
              </span>
              <span className="text-[15px] font-semibold text-slate-900" aria-live="polite">
                {uploadPhase === "reading" ? (
                  "Reading your resume…"
                ) : uploadPhase === "saving" ? (
                  "Saving your resume…"
                ) : dragging ? (
                  "Drop it here"
                ) : (
                  // Phones can't drag a file in, so they get the plain verb.
                  <>
                    <span className="sm:hidden">Choose your resume file</span>
                    <span className="hidden sm:inline">
                      Drop your resume here or{" "}
                      <span className="text-brand underline decoration-brand/30 underline-offset-4">browse</span>
                    </span>
                  </>
                )}
              </span>
              <span className="text-xs text-slate-500">
                {busyUploading ? "This takes a few seconds." : "PDF, DOC, or DOCX"}
              </span>
              <input
                type="file"
                className="sr-only"
                accept=".pdf,.doc,.docx"
                onChange={handleFileInput}
                disabled={busyUploading}
              />
            </label>
          </section>
        </div>
      </StepShell>
    );
  }

  // "resume": have one, or build one.
  return (
    <StepShell
      stage={stage}
      direction={direction}
      step={3}
      title="Do you already have a resume?"
      subtitle="Upload it and we'll lay it out for you, or build one with us section by section."
    >
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-5">
        {[
          {
            key: "upload",
            icon: FileUp,
            title: "Yes, upload it",
            body: "PDF, DOC or DOCX. We'll read it and fill in every section for you.",
            onClick: () => goTo("upload"),
          },
          {
            key: "scratch",
            icon: PenLine,
            title: "No, start from scratch",
            body: `We'll guide you through it: ${WIZARD_SECTION_COUNTS.required} short sections, and ${WIZARD_SECTION_COUNTS.optional} more you can skip.`,
            onClick: startManual,
          },
        ].map(({ key, icon: Icon, title, body, onClick }) => (
          <button
            key={key}
            type="button"
            onClick={onClick}
            className={cn(choiceCardClass(false), "flex-col items-start rounded-3xl p-6 hover:border-brand/50 sm:p-7")}
          >
            <span className={cn(choiceIconClass(false), "h-12 w-12 rounded-2xl group-hover:bg-brand group-hover:text-white")}>
              <Icon className="h-5 w-5" />
            </span>
            <span className="mt-5 flex w-full items-center justify-between gap-3 text-lg font-semibold text-slate-900">
              {title}
              <ArrowRight className="h-5 w-5 shrink-0 -translate-x-1 text-brand opacity-0 transition-[opacity,transform] duration-200 group-hover:translate-x-0 group-hover:opacity-100" />
            </span>
            <span className="mt-1.5 text-sm leading-relaxed text-slate-600">{body}</span>
          </button>
        ))}
      </div>
      <div className="mt-8 flex items-center justify-between gap-3">
        <BackButton onClick={() => goTo("fields")} />
        <button
          type="button"
          onClick={skipResume}
          className="-mr-2 rounded-md px-2 py-2.5 text-sm text-slate-500 underline-offset-4 hover:text-slate-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/30"
        >
          Skip for now
        </button>
      </div>
    </StepShell>
  );
}
