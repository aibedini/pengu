import type { Metadata } from "next";
import Link from "next/link";

import type { ShareCard } from "@/lib/types";
import { friendsText, shareText as t } from "@/lib/fa";
import { frameClass, nameClass } from "@/lib/style";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Art } from "@/components/play/art";

// A public result card: no login, made by the server (POST /share).
const API = process.env.API_INTERNAL_URL ?? "http://localhost:8080";

async function load(code: string): Promise<ShareCard | null> {
  try {
    const r = await fetch(`${API}/api/v1/share/${encodeURIComponent(code)}`, { cache: "no-store" });
    return r.ok ? ((await r.json()) as ShareCard) : null;
  } catch {
    return null;
  }
}

function headline(c: ShareCard): string {
  const p = c.payload as Record<string, string | number | boolean | null>;
  if (c.kind === "night") return t.night[String(p.result)] ?? "";
  if (c.kind === "street") return t.street[String(p.result)] ?? "";
  return Number(p.nightFights) > 0 ? t.record(Number(p.nightWins), Number(p.nightFights)) : friendsText.level(Number(p.level));
}

export async function generateMetadata({ params }: PageProps<"/s/[code]">): Promise<Metadata> {
  const { code } = await params;
  const c = await load(code);
  if (!c) return { title: "PENGU" };
  const title = `${c.username}: ${headline(c)}`;
  return {
    title,
    description: t.about,
    openGraph: { title, description: t.about, images: ["/play/characters/godfather.png"] },
  };
}

export default async function SharePage({ params }: PageProps<"/s/[code]">) {
  const { code } = await params;
  const c = await load(code);
  const p = (c?.payload ?? {}) as Record<string, string | number | boolean | null>;
  const art = c?.kind === "player" ? "characters/capo" : p.result === "WIN" ? "characters/godfather" : "characters/associate";

  return (
    <div className="theme-noir min-h-dvh bg-background text-text-primary">
      <main className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 py-8">
        <h1 className="text-center text-3xl font-black tracking-tight text-ice">PENGU</h1>
        {!c ? (
          <p className="rounded-xl border border-border bg-surface p-4 text-center text-sm text-text-muted">{t.notFound}</p>
        ) : (
          <section className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-gradient-to-b from-surface-elevated via-surface to-background p-5 text-center">
            <span className={cn("flex size-36 items-center justify-center rounded-full bg-surface-elevated", frameClass(c.style.frame))}>
              <Art src={art} size={128} />
            </span>
            <p className={cn("text-2xl font-bold", nameClass(c.style.nameColor))}>
              <bdi>{c.username}</bdi>
            </p>
            <p className="text-xl font-black text-gold">{headline(c)}</p>
            {(c.kind === "night" || c.kind === "street") && p.opponent && <p className="text-sm text-text-muted">{t.vs(String(p.opponent))}</p>}
            {c.kind === "street" && Number(p.bountyFish) > 0 && <p className="text-sm text-combat">{t.bounty(Number(p.bountyFish))}</p>}
            {c.kind === "player" && (
              <p className="text-sm text-text-muted">
                {friendsText.level(Number(p.level))} • {friendsText.league(String(p.league), Number(p.division))}
              </p>
            )}
          </section>
        )}
        <p className="text-center text-sm text-text-muted">{t.about}</p>
        <Button asChild variant="gold" size="lg" className="h-12">
          <Link href={c ? `/welcome?ref=${encodeURIComponent(c.referralCode)}` : "/welcome"}>{t.join}</Link>
        </Button>
        {c && <p className="text-center text-xs text-text-muted">{t.joinNote(c.username)}</p>}
      </main>
    </div>
  );
}
