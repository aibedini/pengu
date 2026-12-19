"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, ChevronLeft, MessageCircle } from "lucide-react";

import { getNotifications, markNotificationsRead } from "@/lib/api";
import type { GameNotification } from "@/lib/types";
import { ago, socialText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { alertIcon, describe } from "@/components/game/messages-parts";
import { BackHeader } from "@/components/play/back-header";
import { NotifySettingsCard } from "@/components/play/notify-settings";
import { toPlay } from "@/components/play/classic-link-bridge";
import { useShell } from "@/components/play/shell-data";

function Row({ n }: { n: GameNotification }) {
  const Icon = alertIcon[n.kind] ?? Bell;
  const { text, href } = describe(n);
  const body = (
    <>
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl border", n.read ? "border-border text-text-muted" : "border-ice/40 bg-ice/10 text-ice")}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm", !n.read && "font-semibold")}>{text}</span>
        <span className="text-[11px] text-text-muted">{ago(n.createdAt)}</span>
      </span>
      {href && <ChevronLeft className="size-4 shrink-0 text-text-muted ltr:rotate-180" aria-hidden />}
      {!n.read && <span className="size-2 shrink-0 rounded-full bg-ice" aria-label={t.newOnes} />}
    </>
  );
  const cls = "flex min-h-14 items-center gap-3 px-3 py-2";
  return (
    <li>
      {href ? (
        <Link href={toPlay(href) ?? href} className={cn(cls, "hover:bg-surface-elevated")}>
          {body}
        </Link>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

/** Handoff 24: the news inbox. Items come from the server only; opening the page marks them read. */
export default function PlayNotifications() {
  const shell = useShell();
  const [items, setItems] = React.useState<GameNotification[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const { refresh } = shell;

  const load = React.useCallback(() => {
    setFailed(false);
    getNotifications().then(
      (r) => {
        setItems(r.notifications);
        if (r.notifications.some((n) => !n.read)) markNotificationsRead().then(refresh, () => undefined);
      },
      () => setFailed(true)
    );
  }, [refresh]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(load);
    return () => cancelAnimationFrame(frame);
  }, [load]);

  const fresh = items?.filter((n) => !n.read) ?? [];
  const old = items?.filter((n) => n.read) ?? [];
  const msgs = shell.unread?.messages ?? 0;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play" back={t.back} title={t.alerts} sub={t.alertsSub} />

      {msgs > 0 && (
        <Link href="/play/messages" className="flex min-h-11 items-center gap-3 rounded-xl border border-ice/40 bg-ice/5 p-3 text-sm hover:bg-ice/10">
          <MessageCircle className="size-5 text-ice" aria-hidden />
          <span className="flex-1">{t.unreadMessages(msgs)}</span>
          <span className="text-xs text-ice">{t.toMessages}</span>
        </Link>
      )}

      <NotifySettingsCard />

      {failed ? (
        <ErrorState onRetry={load} />
      ) : !items ? (
        <LoadingState rows={5} />
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-8 text-center">
          <Bell className="size-8 text-text-muted" aria-hidden />
          <p className="font-semibold">{t.emptyAlerts}</p>
          <p className="text-sm text-text-muted">{t.emptyAlertsSub}</p>
          <Button asChild variant="secondary" className="mt-2 h-11">
            <Link href="/play">{t.back}</Link>
          </Button>
        </div>
      ) : (
        <>
          {fresh.length > 0 && (
            <section aria-labelledby="new-h" className="flex flex-col gap-2">
              <h2 id="new-h" className="text-sm font-bold">
                {t.newOnes}
              </h2>
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-ice/30 bg-surface">
                {fresh.map((n) => (
                  <Row key={n.id} n={n} />
                ))}
              </ul>
            </section>
          )}
          {old.length > 0 && (
            <section aria-labelledby="old-h" className="flex flex-col gap-2">
              <h2 id="old-h" className="text-sm font-bold text-text-muted">
                {t.earlier}
              </h2>
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
                {old.map((n) => (
                  <Row key={n.id} n={n} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
