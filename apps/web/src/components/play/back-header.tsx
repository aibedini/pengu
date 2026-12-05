import Link from "next/link";
import { ArrowRight } from "lucide-react";

/** Page title with a back link (44 px target). */
export function BackHeader({ href, back, title, sub }: { href: string; back: string; title: string; sub?: string }) {
  return (
    <header className="flex items-center gap-3">
      <Link
        href={href}
        aria-label={back}
        className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface hover:border-border-strong"
      >
        <ArrowRight className="size-5 ltr:rotate-180" aria-hidden />
      </Link>
      <div className="min-w-0">
        <h1 className="text-xl font-bold">{title}</h1>
        {sub && <p className="text-xs text-text-muted">{sub}</p>}
      </div>
    </header>
  );
}
