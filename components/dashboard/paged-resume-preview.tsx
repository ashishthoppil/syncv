"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

/**
 * The resume as the pages it prints on, one below the other, instead of one
 * long sheet. The sizes are the PDF's: app/api/generate-pdf prints A4 (Letter
 * for the US templates, which carry their own @page rule) with 12mm side
 * margins and the resume's own top and bottom margin (18mm unless changed in
 * Style), so a page holds the same content here as in the download.
 *
 * The pages are cut by the browser itself: the resume is laid out in CSS
 * columns exactly one page tall, and Chrome splits content into columns with
 * the same engine it uses to split a printout into pages, honouring the
 * templates' keep-together rules, headings and orphan/widow limits. Each page
 * shows one of those columns.
 */

const MM = 96 / 25.4;
const MARGIN_X = 12 * MM;
const PAPER = {
  a4: { width: 210 * MM, height: 297 * MM },
  letter: { width: 8.5 * 96, height: 11 * 96 },
} as const;
// How long edits are gathered before the pages redraw, so typing doesn't
// make them flicker on every key.
const SETTLE_MS = 220;
const PAGE_GAP = 20;
// Space between the columns the pages are cut from; never seen.
const COLUMN_GAP = 40;

export const PagedResumePreview = ({
  html,
  page = "a4",
  marginY = 18,
  zoom = 1,
  className,
}: {
  html: string;
  page?: keyof typeof PAPER;
  /** The page's top and bottom margin in mm (the theme's verticalMargin). */
  marginY?: number;
  /** 1 fits a page to the available width. */
  zoom?: number;
  className?: string;
}) => {
  const paper = PAPER[page];
  const marginYPx = marginY * MM;
  const contentWidth = paper.width - MARGIN_X * 2;
  const contentHeight = paper.height - marginYPx * 2;

  const frameRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const [shown, setShown] = useState({ html, version: 0 });
  const [pageCount, setPageCount] = useState(1);

  // Edits settle before the pages redraw, then fade in.
  useEffect(() => {
    if (html === shown.html) return;
    const timer = window.setTimeout(
      () => setShown((current) => ({ html, version: current.version + 1 })),
      SETTLE_MS
    );
    return () => window.clearTimeout(timer);
  }, [html, shown.html]);

  // One page-tall column per page; the ones that don't fit run off to the side.
  const columns: CSSProperties = {
    width: contentWidth,
    height: contentHeight,
    columnWidth: contentWidth,
    columnGap: COLUMN_GAP,
    columnFill: "auto",
  };

  const measure = useCallback(() => {
    const root = measureRef.current;
    if (!root) return;
    setPageCount(Math.max(1, Math.round((root.scrollWidth + COLUMN_GAP) / (contentWidth + COLUMN_GAP))));
  }, [contentWidth]);

  useLayoutEffect(measure, [measure, shown.html, contentHeight]);

  // Web fonts and a photo can change the layout after it was first measured.
  useEffect(() => {
    const root = measureRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    observer.observe(root.firstElementChild || root);
    document.fonts?.ready.then(() => measure()).catch(() => {});
    root.querySelectorAll("img").forEach((img) => img.addEventListener("load", measure, { once: true }));
    return () => observer.disconnect();
  }, [measure, shown.html]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof ResizeObserver === "undefined") return;
    const update = () => setFrameWidth(frame.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const scale = frameWidth ? (frameWidth / paper.width) * zoom : 0;
  const reduceMotion =
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  return (
    <div ref={frameRef} className={cn("relative w-full", className)}>
      {/* The columns, out of sight, to count the pages. */}
      <div aria-hidden className="pointer-events-none invisible absolute left-0 top-0 h-0 w-0 overflow-hidden">
        <div
          ref={measureRef}
          style={{ ...columns, overflowX: "auto" }}
          dangerouslySetInnerHTML={{ __html: shown.html }}
        />
      </div>

      <div
        key={shown.version}
        // As wide as the widest page when zoomed past the frame, so it scrolls
        // sideways instead of losing its left edge.
        className={cn(
          "flex w-max min-w-full flex-col items-center",
          shown.version && !reduceMotion && "animate-in fade-in-50 duration-300 ease-out"
        )}
        style={{ gap: PAGE_GAP, visibility: scale ? "visible" : "hidden" }}
      >
        {Array.from({ length: pageCount }, (_, index) => (
          <div key={index} className="shrink-0">
            <div
              className="relative overflow-hidden rounded-[3px] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.08),0_14px_34px_-18px_rgba(15,23,42,0.35)] ring-1 ring-slate-200/80"
              style={{ width: paper.width * scale, height: paper.height * scale }}
            >
              <div
                className="absolute left-0 top-0 origin-top-left"
                style={{
                  width: paper.width,
                  height: paper.height,
                  padding: `${marginYPx}px ${MARGIN_X}px`,
                  transform: `scale(${scale})`,
                }}
              >
                {/* Its email and profile links are part of the picture: a tap
                    while scrolling shouldn't open a mail app. */}
                <div
                  className="overflow-hidden [&_a]:pointer-events-none"
                  style={{ width: contentWidth, height: contentHeight }}
                >
                  <div
                    style={{
                      ...columns,
                      transform: `translateX(${-index * (contentWidth + COLUMN_GAP)}px)`,
                    }}
                    dangerouslySetInnerHTML={{ __html: shown.html }}
                  />
                </div>
              </div>
            </div>
            {pageCount > 1 ? (
              <p className="mt-1.5 text-center text-[11px] text-slate-400">
                Page {index + 1} of {pageCount}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
};
