"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Bell, MessageCircle, Users } from "lucide-react";

import { num, socialText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { LoadingState } from "@/components/game/loading-state";
import { FamilyTab, InboxTab } from "@/components/game/messages-parts";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const TABS = [
  { key: "inbox", icon: MessageCircle, label: t.inbox },
  { key: "family", icon: Users, label: t.family },
] as const;

/** Handoff 23: private messages and district chat; news lives on /play/notifications. */
function Hub() {
  const router = useRouter();
  const params = useSearchParams();
  const { unread } = useShell();
  const tab = params.get("tab") === "family" ? "family" : "inbox";
  const alerts = unread?.notifications ?? 0;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.back} title={t.messages} sub={t.messagesSub} />
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label={t.messages} className="grid flex-1 grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1">
          {TABS.map(({ key, icon: Icon, label }) => (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={tab === key}
              onClick={() => router.replace(`/play/messages?tab=${key}`, { scroll: false })}
              className={cn(
                "flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold",
                tab === key ? "bg-gold text-on-gold" : "text-text-muted hover:text-text-primary"
              )}
            >
              <Icon className="size-4" aria-hidden /> {label}
              {key === "inbox" && (unread?.messages ?? 0) > 0 && (
                <span className="rounded-full bg-combat px-1.5 text-[10px] text-white">{num(unread!.messages)}</span>
              )}
            </button>
          ))}
        </div>
        <Link
          href="/play/notifications"
          aria-label={t.alerts}
          className="relative flex size-12 items-center justify-center rounded-xl border border-border bg-surface hover:border-border-strong"
        >
          <Bell className="size-5" aria-hidden />
          {alerts > 0 && <span className="absolute -top-1 -end-1 rounded-full bg-combat px-1.5 text-[10px] text-white">{num(alerts)}</span>}
        </Link>
      </div>
      <div role="tabpanel">{tab === "inbox" ? <InboxTab /> : <FamilyTab />}</div>
    </div>
  );
}

export default function PlayMessages() {
  return (
    <React.Suspense fallback={<div className="px-4 py-6"><LoadingState rows={4} /></div>}>
      <Hub />
    </React.Suspense>
  );
}
