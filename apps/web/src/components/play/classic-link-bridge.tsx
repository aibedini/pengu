"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

/** Classic URL prefix -> its /play twin. Longest prefix first. */
const MAP: [string, string][] = [
  ["/hideouts", "/play/hideouts"],
  ["/hideout", "/play"],
  ["/home", "/play"],
  ["/trade", "/play/market"],
  ["/market", "/play/night-market"],
  ["/battle", "/play/battle"],
  ["/street", "/play/street"],
  ["/tutorial", "/play/tutorial"],
  ["/family", "/play/family"],
  ["/friends", "/play/friends"],
  ["/bounties", "/play/bounties"],
  ["/jobs", "/play/jobs"],
  ["/events", "/play/events"],
  ["/pass", "/play/pass"],
  ["/vip", "/play/vip"],
  ["/invite", "/play/invite"],
  ["/style", "/play/style"],
  ["/players", "/play/player"],
  ["/war", "/play/war"],
  ["/season", "/play/season"],
  ["/missions", "/play/missions"],
  ["/research", "/play/research"],
  ["/crew", "/play/crew"],
  ["/raids", "/play/raids"],
  ["/messages", "/play/messages"],
  ["/leaderboard", "/play/leaderboard"],
  ["/profile", "/play/profile"],
  ["/penguin", "/play/penguin"],
  ["/wallet", "/play/wallet"],
  ["/city", "/play/city"],
];

export function toPlay(href: string): string | null {
  for (const [from, to] of MAP) {
    if (href === from || href.startsWith(`${from}/`) || href.startsWith(`${from}?`)) return to + href.slice(from.length);
  }
  return null;
}

/**
 * Keeps players inside the /play shell while some /play pages still show a
 * classic screen: a click on a classic link is sent to its /play twin. Runs
 * in the capture phase, before the link's own handler.
 */
export function ClassicLinkBridge({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      const href = a?.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("/play")) return;
      const next = toPlay(href);
      if (!next) return;
      e.preventDefault();
      router.push(next);
    };
    el.addEventListener("click", onClick, true);
    return () => el.removeEventListener("click", onClick, true);
  }, [router]);
  return (
    <div ref={ref} className="contents">
      {children}
    </div>
  );
}
