import { cn } from "@/lib/utils";

/**
 * The selectable cards on the onboarding questions (goals, field, have a
 * resume?): white cards that lift on hover and take the brand colour when
 * picked. The card is the `group`, so its icon and tick can follow its state.
 */
export const choiceCardClass = (checked: boolean) =>
  cn(
    "group relative flex cursor-pointer rounded-2xl border bg-white text-left transition-[border-color,box-shadow,background-color,transform] duration-200 ease-out",
    "has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand/15 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/15",
    checked
      ? "border-brand bg-[#FBF9FF] shadow-[0_12px_30px_-18px_rgba(109,40,217,0.55)] ring-1 ring-brand"
      : "border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_14px_30px_-20px_rgba(15,23,42,0.4)] motion-reduce:hover:translate-y-0"
  );

/** The icon tile on a choice card. */
export const choiceIconClass = (checked: boolean) =>
  cn(
    "flex shrink-0 items-center justify-center rounded-xl transition-colors duration-200",
    checked
      ? "bg-brand text-white shadow-[0_6px_16px_-6px_rgba(109,40,217,0.6)]"
      : "bg-slate-100 text-slate-600 group-hover:bg-slate-200/80 group-hover:text-slate-900"
  );

/** The tick on a choice card: a square for "pick any", a circle for fields. */
export const choiceTickClass = (checked: boolean, shape: "square" | "circle") =>
  cn(
    "flex h-5 w-5 shrink-0 items-center justify-center border transition-colors duration-200",
    shape === "circle" ? "rounded-full" : "rounded-md",
    checked ? "border-brand bg-brand text-white" : "border-slate-300 bg-white group-hover:border-slate-400"
  );

/** The tick's check mark pops in when a card is picked. */
export const choiceCheckClass =
  "animate-in zoom-in-50 fade-in-0 duration-200 motion-reduce:animate-none";
