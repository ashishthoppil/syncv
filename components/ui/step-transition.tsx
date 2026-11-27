"use client";

import { useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StepDirection = "forward" | "back";

/**
 * Which way the steps last moved: "back" when `index` went down, else
 * "forward". It only changes when the index does, so a re-render part-way
 * through an animation (typing, say) can't flip its direction.
 */
export const useStepDirection = (index: number): StepDirection => {
  const last = useRef<{ index: number; direction: StepDirection }>({ index, direction: "forward" });
  if (last.current.index !== index) {
    last.current = { index, direction: index < last.current.index ? "back" : "forward" };
  }
  return last.current.direction;
};

/**
 * A step's content sliding in from the side it's coming from: from the right
 * going forward, from the left going back, with a fade. Give it a `key` that
 * changes with the step, so each step mounts afresh and plays it. Reduced
 * motion gets the content with no movement.
 */
export const StepTransition = ({
  direction,
  className,
  children,
}: {
  direction: StepDirection;
  className?: string;
  children: ReactNode;
}) => (
  <div
    className={cn(
      "animate-in fade-in-0 duration-500 [animation-timing-function:cubic-bezier(0.22,1,0.36,1)] fill-mode-both motion-reduce:animate-none",
      direction === "back" ? "slide-in-from-left-8" : "slide-in-from-right-8",
      className
    )}
  >
    {children}
  </div>
);
