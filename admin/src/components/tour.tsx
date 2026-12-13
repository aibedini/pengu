"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight, Lightbulb, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getSeenTours, markTourSeen, resetTours } from "@/lib/game-api";
import { num } from "@/lib/fa";
import { tourById, tourForPath, WELCOME_TOUR, type Tour } from "@/lib/tours";

/**
 * Guided tours. The welcome tour runs on an admin's first sign-in; after that,
 * each page's tour runs the first time that page opens. «راهنمای این صفحه»
 * in the top bar replays the current page's tour at any time.
 *
 * Seen tours are stored on the server (per admin), with localStorage as a
 * fallback so a network hiccup never makes a tour pop up twice in a row.
 */

interface TourContextValue {
  start: (id: string) => void;
  startForPage: () => boolean;
  pageTour: Tour | undefined;
  seen: Set<string>;
  resetAll: () => Promise<void>;
}

const TourContext = createContext<TourContextValue | null>(null);
const LOCAL_KEY = "pengu-admin-tours";

function localSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function TourProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [seen, setSeen] = useState<Set<string> | null>(null);
  const [active, setActive] = useState<{ tour: Tour; step: number } | null>(null);
  const autoShown = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    getSeenTours()
      .then((list) => !cancelled && setSeen(new Set([...list, ...localSeen()])))
      .catch(() => !cancelled && setSeen(new Set(localSeen())));
    return () => {
      cancelled = true;
    };
  }, []);

  const markSeen = useCallback((id: string) => {
    setSeen((prev) => new Set([...(prev ?? []), id]));
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify([...new Set([...localSeen(), id])]));
    } catch {
      /* private mode */
    }
    void markTourSeen(id).catch(() => undefined);
  }, []);

  const start = useCallback((id: string) => {
    const tour = tourById(id);
    if (tour) setActive({ tour, step: 0 });
  }, []);

  const pageTour = useMemo(() => tourForPath(pathname), [pathname]);

  const startForPage = useCallback(() => {
    if (!pageTour) return false;
    setActive({ tour: pageTour, step: 0 });
    return true;
  }, [pageTour]);

  // First sign-in: the welcome tour. Afterwards: each page's tour, once.
  useEffect(() => {
    if (!seen || active) return;
    const next = !seen.has(WELCOME_TOUR) ? tourById(WELCOME_TOUR) : pageTour && !seen.has(pageTour.id) ? pageTour : undefined;
    if (!next || autoShown.current.has(next.id)) return;
    const timer = window.setTimeout(() => {
      autoShown.current.add(next.id);
      setActive({ tour: next, step: 0 });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [seen, pageTour, active]);

  const close = useCallback(() => {
    if (active) markSeen(active.tour.id);
    setActive(null);
  }, [active, markSeen]);

  const resetAll = useCallback(async () => {
    try {
      localStorage.removeItem(LOCAL_KEY);
    } catch {
      /* ignore */
    }
    autoShown.current.clear();
    await resetTours().catch(() => undefined);
    setSeen(new Set());
  }, []);

  const value = useMemo(
    () => ({ start, startForPage, pageTour, seen: seen ?? new Set<string>(), resetAll }),
    [start, startForPage, pageTour, seen, resetAll],
  );

  return (
    <TourContext.Provider value={value}>
      {children}
      {active ? (
        <TourOverlay
          tour={active.tour}
          step={active.step}
          onStep={(step) => setActive({ tour: active.tour, step })}
          onClose={close}
        />
      ) : null}
    </TourContext.Provider>
  );
}

export function useTour() {
  const ctx = useContext(TourContext);
  if (!ctx) throw new Error("useTour must be used inside TourProvider");
  return ctx;
}

type Rect = { top: number; left: number; width: number; height: number };

function TourOverlay({ tour, step, onStep, onClose }: { tour: Tour; step: number; onStep: (n: number) => void; onClose: () => void }) {
  const current = tour.steps[step];
  const last = step === tour.steps.length - 1;
  const [rect, setRect] = useState<Rect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = current.target ? document.querySelector<HTMLElement>(`[data-tour="${current.target}"]`) : null;
    if (!el) {
      const f = requestAnimationFrame(() => setRect(null));
      return () => cancelAnimationFrame(f);
    }
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    const measure = () => {
      const r = el.getBoundingClientRect();
      setRect(r.width && r.height ? { top: r.top, left: r.left, width: r.width, height: r.height } : null);
    };
    const f = requestAnimationFrame(measure);
    const t = window.setTimeout(measure, 350);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(f);
      window.clearTimeout(t);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [current.target]);

  useEffect(() => {
    cardRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      // Right-to-left: the left arrow moves forward.
      if (e.key === "ArrowLeft" && !last) onStep(step + 1);
      if (e.key === "ArrowRight" && step > 0) onStep(step - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, last, onStep, onClose]);

  // Card position: under the target when there is room, above it otherwise,
  // and in the middle of the screen when the step has no target.
  const pad = 8;
  const cardWidth = 380;
  let style: React.CSSProperties = { top: "50%", left: "50%", transform: "translate(-50%, -50%)" };
  if (rect) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - cardWidth / 2), vw - cardWidth - 12);
    const below = rect.top + rect.height + pad + 12;
    style = below + 260 < vh ? { top: below, left } : rect.top > 280 ? { bottom: vh - rect.top + pad + 12, left } : { top: "50%", left: "50%", transform: "translate(-50%, -50%)" };
  }

  return (
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label={tour.title}>
      {rect ? (
        <div
          className="pointer-events-none fixed rounded-lg ring-2 ring-sky-400 transition-all duration-300"
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow: "0 0 0 9999px rgba(3, 7, 18, 0.72)",
          }}
        />
      ) : (
        <div className="fixed inset-0 bg-gray-950/75" />
      )}
      <div className="fixed inset-0" onClick={onClose} />
      <div
        ref={cardRef}
        tabIndex={-1}
        dir="rtl"
        className="fixed w-[380px] max-w-[calc(100vw-24px)] rounded-xl border border-sky-500/30 bg-popover p-5 text-popover-foreground shadow-2xl outline-none"
        style={style}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-sky-300">
            <Lightbulb className="size-3.5" />
            {tour.title}
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label="بستن آموزش">
            <X className="size-4" />
          </button>
        </div>
        <h3 className="text-base font-semibold">{current.title}</h3>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">{current.body}</p>
        {current.happens ? (
          <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm leading-7">
            <span className="font-medium text-amber-300">چه می‌شود؟ </span>
            {current.happens}
          </div>
        ) : null}
        <div className="mt-4 flex items-center justify-between">
          <div className="flex gap-1" aria-label={`قدم ${num(step + 1)} از ${num(tour.steps.length)}`}>
            {tour.steps.map((_, i) => (
              <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? "w-5 bg-sky-400" : "w-1.5 bg-muted-foreground/40"}`} />
            ))}
          </div>
          <div className="flex gap-2">
            {step > 0 ? (
              <Button size="sm" variant="ghost" onClick={() => onStep(step - 1)} className="gap-1">
                <ChevronRight className="size-3.5" /> قبلی
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={onClose}>
                بعداً
              </Button>
            )}
            <Button size="sm" onClick={() => (last ? onClose() : onStep(step + 1))} className="gap-1">
              {last ? "فهمیدم" : "بعدی"} {last ? null : <ChevronLeft className="size-3.5" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
