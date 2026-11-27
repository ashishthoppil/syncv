"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, LayoutGrid, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { RESUME_TEMPLATE_CONFIGS } from "@/components/resume-templates/config";
import type {
  ResumeTemplateConfig,
  ResumeTemplateGroup,
  ResumeTemplateId,
} from "@/components/resume-templates/types";
import {
  renderResumeFromData,
  type ResumeData,
} from "@/components/resume-templates/render";

// A representative resume used to render authentic template thumbnails — every
// template renders the SAME content, so the only difference the user sees is
// the template's styling. It's long enough to fill the portrait crop.
const SAMPLE_RESUME: ResumeData = {
  contact: {
    email: "alex.morgan@email.com",
    phone: "+1 555 0100",
    location: "San Francisco, CA",
    links: [{ url: "linkedin.com/in/alexmorgan" }],
  },
  summary:
    "Product-focused engineer with 6 years building scalable web applications and leading small teams to ship reliably and fast.",
  skills: [
    "Frontend: React, TypeScript, Next.js",
    "Backend: Node.js, PostgreSQL",
    "Cloud: AWS, Docker, CI/CD",
  ],
  experience: [
    {
      designation: "Senior Software Engineer",
      company: "Acme Corp",
      location: "San Francisco, CA",
      duration: "2021 - Present",
      responsibilities: [
        "Led migration to a modular architecture, cutting build times by 40%.",
        "Mentored 4 engineers and raised code-quality standards across the team.",
        "Shipped a design-system refresh adopted by 6 product squads.",
      ],
    },
    {
      designation: "Software Engineer",
      company: "Beta Inc",
      location: "New York, NY",
      duration: "2018 - 2021",
      responsibilities: [
        "Built customer-facing dashboards used by 10k+ monthly users.",
        "Cut API latency 35% by introducing caching and query tuning.",
      ],
    },
  ],
  projects: [
    {
      name: "Open Scheduler",
      responsibilities: ["Open-source calendar sync tool with 1.2k GitHub stars."],
    },
  ],
  education: [
    {
      qualification: "B.S. Computer Science",
      institution: "State University",
      location: "California",
      duration: "2014 - 2018",
      details: [],
    },
  ],
  certifications: ["AWS Certified Solutions Architect"],
  languages: ["English (Native)", "Spanish (B2)"],
  // Only the templates whose region expects these (Europass, Middle East…)
  // render them, so the thumbnails show each convention honestly.
  personal: {
    nationality: "American",
    dateOfBirth: "14/03/1992",
    maritalStatus: "Single",
    workAuthorization: "US Citizen",
    drivingLicence: "Full, clean",
  },
};

// The templates render against an A4-ish page width; the thumbnail scales it to
// fit whatever width the responsive grid cell gives us.
const PAGE_WIDTH = 794;

export const TemplateThumbnail = ({ templateId }: { templateId: ResumeTemplateId }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  const html = useMemo(
    () =>
      renderResumeFromData({
        data: SAMPLE_RESUME,
        templateId,
        candidateName: "Alex Morgan",
        designation: "Senior Software Engineer",
      }),
    [templateId]
  );

  // Scale the fixed-width page to exactly fill the (responsive) cell width.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width || 0;
      if (width) setScale(width / PAGE_WIDTH);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative aspect-[3/4] w-full overflow-hidden bg-white"
      aria-hidden
    >
      <div
        className="absolute left-0 top-0"
        style={{
          width: PAGE_WIDTH,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
          pointerEvents: "none",
          visibility: scale ? "visible" : "hidden",
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {/* Fade the clipped bottom so the cropped page doesn't look cut off. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-white to-transparent" />
    </div>
  );
};

const TEMPLATE_GROUPS: { id: ResumeTemplateGroup; label: string }[] = [
  { id: "regional", label: "Country formats" },
  { id: "modern", label: "Modern" },
];

const TemplateTile = ({
  template,
  active,
  onSelect,
}: {
  template: ResumeTemplateConfig;
  active: boolean;
  onSelect: (id: ResumeTemplateId) => void;
}) => (
  <button
    type="button"
    onClick={() => onSelect(template.id)}
    aria-pressed={active}
    title={template.description}
    className={cn(
      "group relative flex flex-col overflow-hidden rounded-xl border bg-white text-left transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/15",
      active
        ? "border-brand shadow-[0_12px_30px_-18px_rgba(109,40,217,0.55)] ring-1 ring-brand"
        : "border-slate-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md motion-reduce:hover:translate-y-0"
    )}
  >
    {active ? (
      <span className="absolute right-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-brand text-white shadow animate-in zoom-in-50 duration-200 motion-reduce:animate-none">
        <Check className="h-3.5 w-3.5" />
      </span>
    ) : null}
    <div className="border-b border-slate-100">
      <TemplateThumbnail templateId={template.id} />
    </div>
    <div className="px-2.5 py-2 text-center">
      <span
        className={cn(
          "text-xs font-semibold",
          active ? "text-slate-900" : "text-slate-700"
        )}
      >
        {template.label}
      </span>
    </div>
  </button>
);

export const ResumeTemplatePicker = ({
  selected,
  onSelect,
  columns = 3,
}: {
  selected: ResumeTemplateId;
  onSelect: (id: ResumeTemplateId) => void;
  columns?: 2 | 3;
}) => (
  <div className="space-y-4">
    {TEMPLATE_GROUPS.map((group, index) => {
      const templates = RESUME_TEMPLATE_CONFIGS.filter(
        (template) => template.group === group.id
      );
      const isLast = index === TEMPLATE_GROUPS.length - 1;
      return (
        <div key={group.id}>
          <p className="mb-2.5 text-[13px] font-medium text-slate-500">{group.label}</p>
          <div className={cn("grid gap-3", columns === 2 ? "grid-cols-2 gap-4" : "grid-cols-3")}>
            {templates.map((template) => (
              <TemplateTile
                key={template.id}
                template={template}
                active={selected === template.id}
                onSelect={onSelect}
              />
            ))}

            {/* Placeholder tile — more templates are on the way. */}
            {isLast ? (
              <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-3 text-center">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-400 shadow-sm">
                  <Sparkles className="h-4 w-4" />
                </span>
                <span className="text-xs font-semibold text-slate-600">More on the way</span>
                <span className="text-[11px] leading-snug text-slate-400">
                  New templates coming soon
                </span>
              </div>
            ) : null}
          </div>
        </div>
      );
    })}
  </div>
);

// The five shown beside a preview, a mix of modern and country formats. The
// rest are a click away in the side panel.
const FEATURED_TEMPLATES: ResumeTemplateId[] = [
  "bold-modern",
  "us-standard",
  "classic-blue",
  "uk-cv",
  "minimal-slate",
];

const featuredTemplates = (selected: ResumeTemplateId) => {
  // Whatever is in use is always one of the five, in place of the last.
  const ids = FEATURED_TEMPLATES.includes(selected)
    ? FEATURED_TEMPLATES
    : [...FEATURED_TEMPLATES.slice(0, -1), selected];
  return ids
    .map((id) => RESUME_TEMPLATE_CONFIGS.find((template) => template.id === id))
    .filter((template): template is ResumeTemplateConfig => Boolean(template));
};

/**
 * Where the templates panel goes for something at `element`: the page, or the
 * dialog it sits in, since a modal dialog blocks clicks everywhere outside
 * itself.
 */
export const templateDrawerHost = (element: Element | null) =>
  element?.closest<HTMLElement>('[role="dialog"]') ?? document.body;

/**
 * Every template, in a panel that slides in from the right edge (a sheet up
 * from the bottom on phones). It doesn't block the page, so the resume can be
 * watched changing while you pick; the cross or Escape closes it.
 */
export const TemplateDrawer = ({
  container,
  selected,
  onSelect,
  onClose,
}: {
  container: HTMLElement;
  selected: ResumeTemplateId;
  onSelect: (id: ResumeTemplateId) => void;
  onClose: () => void;
}) => {
  const [closing, setClosing] = useState(false);
  const close = () => setClosing(true);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setClosing(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return createPortal(
    <aside
      data-template-drawer=""
      aria-label="All templates"
      onAnimationEnd={(event) => {
        if (closing && event.target === event.currentTarget) onClose();
      }}
      className={cn(
        "fixed z-[95] flex flex-col bg-white",
        // Phones: a sheet over the lower part of the screen, leaving the top
        // of the page in view. Wider: a panel down the right edge.
        "inset-x-0 bottom-0 max-h-[64dvh] rounded-t-3xl shadow-[0_-24px_60px_-28px_rgba(15,23,42,0.45)] ring-1 ring-slate-200/80",
        "sm:inset-x-auto sm:inset-y-0 sm:right-0 sm:max-h-none sm:w-full sm:max-w-[26rem] sm:rounded-none sm:border-l sm:border-slate-200 sm:shadow-[-28px_0_60px_-32px_rgba(15,23,42,0.45)] sm:ring-0",
        closing
          ? "animate-out fill-mode-forwards duration-200 ease-in max-sm:slide-out-to-bottom sm:slide-out-to-right"
          : "animate-in duration-300 ease-out max-sm:slide-in-from-bottom sm:slide-in-from-right"
      )}
    >
      {/* A sheet's grab handle; tapping it closes the sheet. */}
      <button
        type="button"
        aria-hidden
        tabIndex={-1}
        onClick={close}
        className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-300 sm:hidden"
      />
      <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 pb-4 pt-3 sm:px-6 sm:pt-[calc(1.25rem+env(safe-area-inset-top))]">
        <div>
          <h2 className="text-base font-semibold text-slate-900">All templates</h2>
          <p className="mt-0.5 text-sm text-slate-500">Your resume updates as you pick.</p>
        </div>
        <button
          type="button"
          aria-label="Close templates"
          onClick={close}
          className="-mr-2 rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
        >
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="touch-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 sm:px-6">
        <ResumeTemplatePicker selected={selected} onSelect={onSelect} columns={2} />
      </div>
    </aside>,
    container
  );
};

/**
 * Five templates as a strip of thumbnails at the edge of a resume preview (a
 * column beside the page on wide screens, a row above it on narrow ones), with
 * the rest in a side panel, so switching never means leaving the page.
 */
export const ResumeTemplateRail = ({
  selected,
  onSelect,
  className,
}: {
  selected: ResumeTemplateId;
  onSelect: (id: ResumeTemplateId) => void;
  className?: string;
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  // Where the side panel goes: the page, or the dialog this strip sits in,
  // since a modal dialog blocks clicks everywhere outside itself.
  const [drawerHost, setDrawerHost] = useState<HTMLElement | null>(null);
  const openDrawer = () => setDrawerHost(templateDrawerHost(rootRef.current));

  return (
    <div
      ref={rootRef}
      className={cn(
        "no-scrollbar flex gap-4 overflow-x-auto lg:flex-col lg:gap-5 lg:overflow-y-auto lg:overflow-x-hidden",
        className
      )}
    >
      {featuredTemplates(selected).map((template) => {
        const active = selected === template.id;
        return (
          <button
            key={template.id}
            type="button"
            onClick={() => onSelect(template.id)}
            aria-pressed={active}
            aria-label={`${template.label} template`}
            title={template.description}
            className="group w-[84px] shrink-0 text-left focus-visible:outline-none"
          >
            <span
              className={cn(
                "relative block overflow-hidden rounded-lg border bg-white shadow-sm transition",
                active
                  ? "border-slate-900 ring-2 ring-slate-900/15"
                  : "border-slate-200 group-hover:-translate-y-0.5 group-hover:border-slate-400 group-hover:shadow-md group-focus-visible:ring-2 group-focus-visible:ring-slate-900/20"
              )}
            >
              {active ? (
                <span className="absolute right-1.5 top-1.5 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-white">
                  <Check className="h-2.5 w-2.5" strokeWidth={3} />
                </span>
              ) : null}
              <TemplateThumbnail templateId={template.id} />
            </span>
            <span
              className={cn(
                "mt-1.5 block truncate text-center text-[11px]",
                active ? "font-semibold text-slate-900" : "font-medium text-slate-500"
              )}
            >
              {template.label}
            </span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={openDrawer}
        className="relative flex w-[84px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white/70 px-2 py-3 text-center text-[11px] font-medium text-slate-600 transition-colors hover:border-slate-400 hover:bg-white hover:text-slate-900 max-lg:aspect-[3/4] lg:flex-row lg:py-2"
      >
        <LayoutGrid className="h-4 w-4 shrink-0" />
        <span>
          View all
          <span className="sr-only"> templates</span>
        </span>
      </button>
      {drawerHost ? (
        <TemplateDrawer
          container={drawerHost}
          selected={selected}
          onSelect={onSelect}
          onClose={() => setDrawerHost(null)}
        />
      ) : null}
    </div>
  );
};
