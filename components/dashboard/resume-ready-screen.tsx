"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, Check, CircleCheckBig, PenLine, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PagedResumePreview } from "@/components/dashboard/paged-resume-preview";
import { ResumeTemplateRail } from "@/components/dashboard/template-picker";
import { BaseResumeWizard } from "@/components/onboarding/base-resume-wizard";
import {
  getResumeTemplateConfig,
  resolveResumeTemplateTheme,
} from "@/components/resume-templates/config";
import type { ResumeTemplateId } from "@/components/resume-templates/types";
import { stepHasContent, type BaseResumeDraft } from "@/components/dashboard/resume-form";
import type { BaseResumeRecord } from "@/lib/base-resume";

const hasText = (entry: object) =>
  Object.values(entry).some((value) => typeof value === "string" && value.trim());

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** What was read into the resume, for the checklist beside the preview. */
const pickedUp = (draft: BaseResumeDraft) => {
  const roles = draft.experiences.filter(hasText).length;
  const skills = draft.skillCategories.reduce((sum, group) => sum + group.items.length, 0);
  const education = draft.educations.filter(hasText).length;
  const projects = draft.projects.filter(hasText).length;
  return [
    draft.candidateName.trim() || draft.email.trim() ? "Name and contact details" : "",
    draft.summary.trim() ? "Professional summary" : "",
    roles ? plural(roles, "role") : "",
    skills ? plural(skills, "skill") : "",
    education ? plural(education, "qualification") : "",
    projects ? plural(projects, "project") : "",
  ].filter(Boolean);
};

/**
 * The required parts the file didn't have: the ones the step-by-step editor
 * won't let a resume be saved without. Each names the editor step to open.
 */
const missingRequired = (draft: BaseResumeDraft) =>
  [
    !draft.candidateName.trim() && { label: "Your name", step: "personal" },
    !draft.email.trim() && { label: "Email address", step: "personal" },
    !(draft.experienceYears.trim() && Number.isFinite(Number(draft.experienceYears))) && {
      label: "Years of experience",
      step: "personal",
    },
    !stepHasContent.skills(draft) && { label: "Skills", step: "skills" },
    !stepHasContent.summary(draft) && { label: "Professional summary", step: "summary" },
    !stepHasContent.education(draft) && { label: "Education", step: "education" },
  ].filter((item): item is { label: string; step: string } => Boolean(item));

/**
 * What a new user sees the moment onboarding saves their first resume: the
 * whole screen given to it, laid out as the page they'll download, with the
 * templates beside it. "Looks good!" takes them into the dashboard; "Edit
 * Resume" opens the same section-by-section editor onboarding uses, and saving
 * there brings them back here to see the result.
 */
export const ResumeReadyScreen = ({
  user,
  record,
  html,
  onLooksGood,
  onSaved,
  onTemplateChange,
  onClose,
}: {
  user: { id?: string; email?: string } | null;
  record: BaseResumeRecord;
  /** The record rendered in its template, photo included. */
  html: string;
  onLooksGood: () => void;
  onSaved: (record: BaseResumeRecord) => void;
  onTemplateChange: (template: ResumeTemplateId) => void;
  /** Escape: back to Resumes, where it is saved either way. */
  onClose: () => void;
}) => {
  // The editor step open, or null while showing the preview.
  const [editingStep, setEditingStep] = useState<string | null>(null);
  const { draft } = record;
  const checklist = pickedUp(draft);
  const missing = missingRequired(draft);

  return (
    <Dialog.Root open onOpenChange={(open) => (open ? null : onClose())}>
      <Dialog.Portal>
        <Dialog.Content
          onOpenAutoFocus={(event) => event.preventDefault()}
          // Escape with a date picker or the templates panel open closes that,
          // not the whole screen.
          onEscapeKeyDown={(event) => {
            if (document.querySelector("[data-radix-popper-content-wrapper], [data-template-drawer]")) {
              event.preventDefault();
            }
          }}
          aria-describedby={undefined}
          className="fixed inset-0 z-[80] flex flex-col bg-slate-50 outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0"
        >
          {editingStep ? (
            <>
              <header className="shrink-0 border-b border-slate-200 bg-white px-5 pb-4 pt-[calc(1rem+env(safe-area-inset-top))] sm:px-8">
                <div className="mx-auto max-w-5xl">
                  <Dialog.Title className="text-lg font-semibold text-slate-900 sm:text-xl">
                    Edit your resume
                  </Dialog.Title>
                  <p className="mt-0.5 text-sm text-slate-500">
                    Go through each section. Saving updates{" "}
                    <span className="break-anywhere font-medium text-slate-700">{record.name}</span>.
                  </p>
                </div>
              </header>
              <div className="touch-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6 sm:px-8 sm:pt-8">
                <BaseResumeWizard
                  user={user}
                  initialDraft={draft}
                  mode="manual"
                  initialStepKey={editingStep}
                  existing={{
                    id: record.id,
                    name: record.name,
                    template: record.template,
                    overrides: record.overrides,
                  }}
                  onCancel={() => setEditingStep(null)}
                  onComplete={(saved) => {
                    onSaved(saved);
                    setEditingStep(null);
                  }}
                />
              </div>
            </>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Phones scroll the whole page as one, so the resume isn't
                  squeezed under the heading; wide screens scroll each column. */}
              <div className="touch-scroll min-h-0 flex-1 overflow-y-auto lg:flex lg:overflow-hidden">
                <aside className="border-b border-slate-200 bg-white px-5 pb-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-8 lg:flex lg:w-[26rem] lg:shrink-0 lg:flex-col lg:overflow-y-auto lg:border-b-0 lg:border-r lg:px-10 lg:py-12">
                  <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                    <CircleCheckBig className="h-3.5 w-3.5" />
                    Saved to Resumes
                  </span>
                  <Dialog.Title className="mt-3 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl lg:mt-5">
                    Here&apos;s your base resume
                  </Dialog.Title>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
                    Every scan starts from{" "}
                    <span className="break-anywhere font-medium text-slate-800">{record.name}</span>:
                    we&apos;ll tailor it to each job you scan. Check it looks right and pick a
                    template you like.
                  </p>

                  {missing.length ? (
                    <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 lg:mt-7">
                      <p className="text-sm font-semibold text-amber-900">
                        {missing.length === 1
                          ? "1 required section is missing"
                          : `${missing.length} required sections are missing`}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-amber-800">
                        We couldn&apos;t find these in your file. Add them before your first scan.
                      </p>
                      <ul className="mt-3 flex flex-wrap gap-1.5">
                        {missing.map((item) => (
                          <li key={item.label}>
                            <button
                              type="button"
                              onClick={() => setEditingStep(item.step)}
                              className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-300 transition hover:ring-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
                            >
                              <Plus className="h-3 w-3" strokeWidth={2.5} />
                              {item.label}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {checklist.length ? (
                    <ul className="mt-7 hidden space-y-2.5 lg:block">
                      {checklist.map((item) => (
                        <li key={item} className="flex items-center gap-2.5 text-sm text-slate-700">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white">
                            <Check className="h-3 w-3" strokeWidth={3} />
                          </span>
                          {item}
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <div className="mt-auto hidden flex-col gap-2.5 pt-10 lg:flex">
                    <Button className="h-12 rounded-full text-[15px] md:h-11" onClick={onLooksGood}>
                      Looks good!
                      <ArrowRight />
                    </Button>
                    <Button
                      variant="outline"
                      className="h-12 rounded-full text-[15px] md:h-11"
                      onClick={() => setEditingStep("personal")}
                    >
                      <PenLine />
                      Edit Resume
                    </Button>
                  </div>
                </aside>

                <main className="touch-scroll bg-gradient-to-b from-slate-100 to-slate-200/70 px-4 py-5 sm:px-8 sm:py-8 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-10 lg:py-12">
                  <div className="mx-auto flex w-full max-w-[920px] flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
                    <div className="min-w-0 flex-1 max-lg:order-2">
                      <PagedResumePreview
                        html={html}
                        page={getResumeTemplateConfig(record.template).layout.page}
                        marginY={resolveResumeTemplateTheme(record.template, record.overrides).verticalMargin}
                      />
                    </div>
                    {/* Beside the page on wide screens, a row above it on phones. */}
                    <div className="lg:sticky lg:top-0 lg:w-[96px] lg:shrink-0">
                      <p className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Template
                      </p>
                      <ResumeTemplateRail
                        selected={record.template}
                        onSelect={onTemplateChange}
                        className="max-lg:-mx-4 max-lg:px-4 lg:max-h-[calc(100dvh-9rem)] lg:px-1 lg:pt-0.5"
                      />
                    </div>
                  </div>
                </main>
              </div>

              <footer className="flex shrink-0 gap-2.5 border-t border-slate-200 bg-white px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 sm:px-8 lg:hidden">
                <Button
                  variant="outline"
                  className="h-12 flex-1 rounded-full text-[15px] md:h-11"
                  onClick={() => setEditingStep("personal")}
                >
                  <PenLine />
                  Edit Resume
                </Button>
                <Button className="h-12 flex-1 rounded-full text-[15px] md:h-11" onClick={onLooksGood}>
                  Looks good!
                  <ArrowRight />
                </Button>
              </footer>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
