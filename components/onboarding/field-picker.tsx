"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChartColumn,
  ClipboardList,
  CodeXml,
  GraduationCap,
  Handshake,
  Headset,
  Landmark,
  Loader2,
  Megaphone,
  Palette,
  Scale,
  Shapes,
  Stethoscope,
  Truck,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The second onboarding question: the field the user works in, or wants to.
 * Kept on the account (user_metadata.onboarding_fields) for later screens to
 * lean on, such as which remote jobs to show first.
 */

// Stored on the account, so an id must never be renamed — change the copy.
export type OnboardingField =
  | "software"
  | "data"
  | "design"
  | "product"
  | "marketing"
  | "sales"
  | "customer_support"
  | "finance"
  | "hr"
  | "operations"
  | "engineering"
  | "healthcare"
  | "education"
  | "legal"
  | "other";

type FieldOption = {
  id: OnboardingField;
  title: string;
  description: string;
  icon: LucideIcon;
};

export const ONBOARDING_FIELDS: FieldOption[] = [
  { id: "software", title: "Software & IT", description: "Development, DevOps, QA and IT support", icon: CodeXml },
  { id: "data", title: "Data & Analytics", description: "Analysis, data science and BI", icon: ChartColumn },
  { id: "design", title: "Design & Creative", description: "UI/UX, graphic, brand and content design", icon: Palette },
  { id: "product", title: "Product & Projects", description: "Product management and project delivery", icon: ClipboardList },
  { id: "marketing", title: "Marketing & Comms", description: "Growth, content, SEO, PR and social", icon: Megaphone },
  { id: "sales", title: "Sales & Partnerships", description: "Account management and business development", icon: Handshake },
  { id: "customer_support", title: "Customer Success", description: "Onboarding, service and support", icon: Headset },
  { id: "finance", title: "Finance & Accounting", description: "Accounting, audit, FP&A and banking", icon: Landmark },
  { id: "hr", title: "People & HR", description: "Recruiting, people ops and L&D", icon: Users },
  { id: "operations", title: "Operations & Supply Chain", description: "Logistics, procurement and business ops", icon: Truck },
  { id: "engineering", title: "Engineering & Manufacturing", description: "Mechanical, civil, electrical and production", icon: Wrench },
  { id: "healthcare", title: "Healthcare & Life Sciences", description: "Clinical, nursing, pharma and research", icon: Stethoscope },
  { id: "education", title: "Education & Training", description: "Teaching, tutoring and course design", icon: GraduationCap },
  { id: "legal", title: "Legal & Compliance", description: "Law, contracts, risk and regulation", icon: Scale },
  { id: "other", title: "Something else", description: "Not listed here, or still deciding", icon: Shapes },
];

const FIELD_IDS = new Set<string>(ONBOARDING_FIELDS.map((field) => field.id));

/** Drops anything that isn't a current field id — the stored value is user data. */
export const parseStoredFields = (value: unknown): OnboardingField[] =>
  Array.isArray(value)
    ? (value.filter((field) => typeof field === "string" && FIELD_IDS.has(field)) as OnboardingField[])
    : [];

export const FieldPicker = ({
  initialFields = [],
  busy = false,
  onBack,
  onContinue,
}: {
  initialFields?: OnboardingField[];
  /** Saving — locks the form so a double tap can't fire twice. */
  busy?: boolean;
  onBack: () => void;
  onContinue: (fields: OnboardingField[]) => void;
}) => {
  const [selected, setSelected] = useState<OnboardingField[]>(initialFields);

  const toggle = (field: OnboardingField) =>
    setSelected((current) =>
      current.includes(field) ? current.filter((id) => id !== field) : [...current, field]
    );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!selected.length || busy) return;
    // Kept in display order, whatever order they were ticked in.
    onContinue(ONBOARDING_FIELDS.map((field) => field.id).filter((id) => selected.includes(id)));
  };

  return (
    <form onSubmit={handleSubmit}>
      <fieldset disabled={busy}>
        <legend className="sr-only">Choose your fields</legend>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {ONBOARDING_FIELDS.map(({ id, title, description, icon: Icon }) => {
            const checked = selected.includes(id);
            return (
              <label
                key={id}
                className={cn(
                  "relative flex cursor-pointer items-center gap-3 rounded-2xl border bg-white px-3.5 py-3 text-left shadow-sm transition-[border-color,box-shadow,background-color]",
                  "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-slate-900/30 has-[:focus-visible]:ring-offset-2",
                  checked
                    ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                    : "border-slate-200 hover:border-slate-300 hover:shadow"
                )}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={checked}
                  onChange={() => toggle(id)}
                />
                <span
                  aria-hidden
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors",
                    checked ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold leading-snug text-slate-900">
                    {title}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-slate-500">
                    {description}
                  </span>
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors",
                    checked
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-300 bg-white"
                  )}
                >
                  {checked ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-8 flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button
          type="button"
          variant="ghost"
          className="h-11 rounded-full px-4 text-slate-600"
          onClick={onBack}
          disabled={busy}
        >
          <ArrowLeft />
          Back
        </Button>
        <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center">
          <p aria-live="polite" className="text-center text-sm text-slate-500">
            {selected.length ? null : "Pick at least one to continue."}
          </p>
          <Button
            type="submit"
            className="h-12 rounded-full px-6 text-[15px] md:h-11"
            disabled={!selected.length || busy}
          >
            {busy ? <Loader2 className="animate-spin" /> : null}
            Continue
            {busy ? null : <ArrowRight />}
          </Button>
        </div>
      </div>
    </form>
  );
};
