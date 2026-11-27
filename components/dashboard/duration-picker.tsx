"use client";

import { useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * A duration ("Sep 2024 - Jan 2025", "2015 - 2019", "Jan 2021 - Present") picked
 * as a From and a To month instead of typed. The value stays the same plain
 * string it always was, because the templates, the optimizer and the scoring
 * all read durations as text; this only changes how it is entered.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_INDEX: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};
const MIN_YEAR = 1950;
// Far enough ahead for an expected graduation.
const MAX_YEAR = new Date().getFullYear() + 8;

/** `month` is 0–11, or null for a year on its own ("2019"). */
export type MonthYear = { year: number; month: number | null };
type DurationEnd = MonthYear | "present" | null;
type Duration = { from: MonthYear | null; to: DurationEnd };

const PRESENT_RE = /^(present|current|now|ongoing|today|till date|to date)$/i;

const parseDate = (text: string): MonthYear | null => {
  const value = text.trim().replace(/[.,]/g, " ").replace(/\s+/g, " ");
  const named = value.match(/^([a-z]{3,9}) (\d{4})$/i);
  if (named) {
    const month = MONTH_INDEX[named[1].slice(0, 3).toLowerCase()];
    return month === undefined ? null : { year: Number(named[2]), month };
  }
  const numeric = value.match(/^(\d{1,2})[/-](\d{4})$/);
  if (numeric && Number(numeric[1]) >= 1 && Number(numeric[1]) <= 12) {
    return { year: Number(numeric[2]), month: Number(numeric[1]) - 1 };
  }
  const yearOnly = value.match(/^(\d{4})$/);
  return yearOnly ? { year: Number(yearOnly[1]), month: null } : null;
};

const parseEnd = (text: string): DurationEnd =>
  PRESENT_RE.test(text.trim()) ? "present" : parseDate(text);

/** The two ends of a duration, or null when the text isn't one this can read. */
export const parseDuration = (value: string): Duration | null => {
  const text = value.trim().replace(/[–—]/g, " - ");
  if (!text) return { from: null, to: null };
  // A spaced dash or a word between the ends; a bare dash only when both sides
  // read as dates, so "09-2024" stays one date.
  const spaced = text.split(/\s+-\s+|\s+(?:to|until|till)\s+/i);
  const bare = text.split("-");
  const sides =
    spaced.length === 2
      ? spaced
      : bare.length === 2 && parseDate(bare[0]) && parseEnd(bare[1])
        ? bare
        : [text];
  if (sides.length === 1) {
    const single = parseDate(sides[0]);
    return single ? { from: single, to: null } : null;
  }
  const from = parseDate(sides[0]);
  const to = parseEnd(sides[1]);
  return from && to ? { from, to } : null;
};

const formatDate = ({ year, month }: MonthYear) =>
  month === null ? String(year) : `${MONTHS[month]} ${year}`;

export const formatDuration = ({ from, to }: Duration) => {
  const end = to === "present" ? "Present" : to ? formatDate(to) : "";
  const start = from ? formatDate(from) : "";
  return start && end ? `${start} - ${end}` : start || end;
};

const monthValue = ({ year, month }: MonthYear, end: boolean) =>
  year * 12 + (month ?? (end ? 11 : 0));

const MonthYearField = ({
  label,
  value,
  onChange,
  allowPresent = false,
  startYear,
  triggerClass,
}: {
  label: string;
  value: DurationEnd;
  onChange: (next: DurationEnd) => void;
  allowPresent?: boolean;
  /** The year to open on when nothing is picked yet. */
  startYear?: number;
  triggerClass: string;
}) => {
  const selected = value && value !== "present" ? value : null;
  const openingYear = () => selected?.year ?? startYear ?? new Date().getFullYear();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(openingYear);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Opened inside a modal dialog (Edit Resume's full-screen editor), the
  // picker has to live inside it: the dialog blocks clicks everywhere else.
  const [container, setContainer] = useState<HTMLElement | null>(null);

  const pick = (next: DurationEnd) => {
    onChange(next);
    setOpen(false);
  };
  const shown = value === "present" ? "Present" : selected ? formatDate(selected) : "";

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setYear(openingYear());
          setContainer(triggerRef.current?.closest<HTMLElement>('[role="dialog"]') ?? null);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          aria-label={shown ? `${label}: ${shown}` : `Choose ${label.toLowerCase()} date`}
          className={cn(triggerClass, "flex items-center justify-between gap-2 text-left")}
        >
          <span className={cn("truncate", !shown && "text-slate-400")}>{shown || "Month / year"}</span>
          <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        container={container}
        align="start"
        className="z-[90] w-64 p-3"
        // Closes even when a dialog around it has already claimed the key (the
        // resume screen does, to stay open), which would otherwise stop Radix.
        onEscapeKeyDown={() => setOpen(false)}
      >
        {allowPresent ? (
          <button
            type="button"
            onClick={() => pick("present")}
            className={cn(
              "mb-3 w-full rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
              value === "present"
                ? "border-brand bg-brand text-white"
                : "border-slate-200 text-slate-700 hover:bg-slate-50"
            )}
          >
            Present
          </button>
        ) : null}
        <div className="flex items-center justify-between">
          <button
            type="button"
            aria-label="Previous year"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
            onClick={() => setYear((current) => current - 1)}
            disabled={year <= MIN_YEAR}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-semibold tabular-nums text-slate-900">{year}</span>
          <button
            type="button"
            aria-label="Next year"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
            onClick={() => setYear((current) => current + 1)}
            disabled={year >= MAX_YEAR}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {MONTHS.map((name, month) => {
            const active = selected?.year === year && selected.month === month;
            return (
              <button
                key={name}
                type="button"
                aria-pressed={active}
                onClick={() => pick({ year, month })}
                className={cn(
                  "rounded-lg px-2 py-1.5 text-sm transition-colors",
                  active ? "bg-brand font-medium text-white" : "text-slate-700 hover:bg-brand/5 hover:text-brand"
                )}
              >
                {name}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
          <button
            type="button"
            onClick={() => pick({ year, month: null })}
            className={cn(
              "rounded px-1 py-0.5 text-slate-600 hover:text-slate-900",
              selected?.year === year && selected.month === null && "font-semibold text-slate-900"
            )}
          >
            Just the year
          </button>
          {value ? (
            <button
              type="button"
              onClick={() => pick(null)}
              className="rounded px-1 py-0.5 text-slate-500 hover:text-rose-600"
            >
              Clear
            </button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
};

/**
 * From and To, side by side. Takes the width of two form columns; the two
 * pickers sit in a grid of their own.
 */
export const DurationPicker = ({
  value,
  onChange,
  labelClass,
  triggerClass,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  labelClass: string;
  /** The surrounding form's input style, so the pickers match its fields. */
  triggerClass: string;
  className?: string;
}) => {
  const parsed = parseDuration(value);
  const { from, to } = parsed ?? { from: null, to: null };
  const set = (next: Duration) => onChange(formatDuration(next));
  const backwards =
    from && to && to !== "present" && monthValue(to, true) < monthValue(from, false);

  return (
    <div className={cn("grid grid-cols-2 gap-x-3 gap-y-1.5 sm:gap-x-4", className)}>
      <div className="space-y-1.5">
        <span className={labelClass}>From</span>
        <MonthYearField
          label="From"
          value={from}
          onChange={(next) => set({ from: next === "present" ? null : next, to })}
          triggerClass={triggerClass}
        />
      </div>
      <div className="space-y-1.5">
        <span className={labelClass}>To</span>
        <MonthYearField
          label="To"
          value={to}
          allowPresent
          startYear={from?.year}
          onChange={(next) => set({ from, to: next })}
          triggerClass={triggerClass}
        />
      </div>
      {parsed === null && value.trim() ? (
        <p className="col-span-2 text-xs text-amber-700">
          Currently “{value.trim()}”. Pick the dates to replace it.
        </p>
      ) : null}
      {backwards ? (
        <p className="col-span-2 text-xs text-rose-600">The end date is before the start date.</p>
      ) : null}
    </div>
  );
};
