"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, Sparkles } from "lucide-react";

import { getTodo } from "@/lib/api";
import type { TodoItem } from "@/lib/types";
import { todoText, todoTitle } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { toPlay } from "@/components/play/classic-link-bridge";

/** "What now?": the server's three most useful next steps, with a red dot on urgent ones. */
export function TodoCard({ limit = 3 }: { limit?: number }) {
  const [items, setItems] = React.useState<TodoItem[] | null>(null);

  React.useEffect(() => {
    let live = true;
    const load = () => getTodo().then((r) => live && setItems(r.items), () => live && setItems([]));
    load();
    const id = window.setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, []);

  const shown = (items ?? []).filter((i) => todoText[i.key]).slice(0, limit);
  if (items && shown.length === 0) return null;

  return (
    <section aria-label={todoTitle} className="rounded-2xl border border-gold/30 bg-gold/5 p-3">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-bold">
        <Sparkles className="size-4 text-gold" aria-hidden /> {todoTitle}
      </h2>
      {!items ? (
        <div className="h-24 animate-pulse rounded-xl bg-surface" aria-busy="true" />
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((it) => (
            <li key={it.key}>
              <Link
                href={toPlay(it.href) ?? it.href}
                className="relative flex min-h-11 items-center gap-3 rounded-xl border border-border bg-surface px-3 text-sm hover:border-border-strong"
              >
                <span className={cn("size-2 shrink-0 rounded-full", it.urgent ? "bg-combat" : "bg-gold/60")} aria-hidden />
                <span className="flex-1">{todoText[it.key](it.count ?? 0)}</span>
                <ChevronLeft className="size-4 shrink-0 text-text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
