"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftRight,
  Eye,
  GraduationCap,
  ShieldAlert, Bell, Hammer, Medal, MessageCircle, Flame, Swords, Flag, Users, Inbox } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  getConversations,
  getDistrictChat,
  getNotifications,
  markNotificationsRead,
  postDistrictChat,
} from "@/lib/api";
import type { ChatMessage, Conversation, GameNotification, NotificationKind } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChatComposer, ChatLog } from "@/components/game/chat-log";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { buildingLabel } from "@/components/game/goods";
import type { BuildingKey } from "@/lib/types";
import { cn } from "@/lib/utils";

type Tab = "inbox" | "family" | "alerts";
const POLL_MS = 5000;

function onAuthError(err: unknown, router: ReturnType<typeof useRouter>): ApiError | null {
  if (err instanceof ApiError && err.status === 401) {
    router.replace("/dev-login");
    return null;
  }
  return err instanceof ApiError ? err : new ApiError(0, "NETWORK", "Could not reach the city.");
}

function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function InboxTab() {
  const router = useRouter();
  const [convs, setConvs] = React.useState<Conversation[] | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [to, setTo] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      setConvs((await getConversations()).conversations);
      setError(null);
    } catch (err) {
      setError(onAuthError(err, router));
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(frame);
  }, [load]);

  if (error && !convs) return <ErrorState message={error.message} onRetry={load} />;
  if (!convs) return <LoadingState rows={4} />;

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = to.trim();
          if (name) router.push(`/messages/${encodeURIComponent(name)}`);
        }}
      >
        <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Player name" aria-label="Player name" />
        <Button type="submit" variant="secondary" disabled={!to.trim()}>
          Write
        </Button>
      </form>
      {convs.length === 0 ? (
        <EmptyState icon={Inbox} title="No messages yet" description="Write to a player by name, or talk to your family." />
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {convs.map((c) => (
            <Link
              key={c.peer}
              href={`/messages/${encodeURIComponent(c.peer)}`}
              className="flex items-center gap-3 px-4 py-3 transition-colors duration-200 ease-out-expo hover:bg-surface-elevated"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated font-display text-sm font-bold uppercase">
                {c.peer.slice(0, 1)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <span className="truncate">{c.peer}</span>
                  <span className="text-[10px] font-normal text-text-muted">{timeAgo(c.lastAt)}</span>
                </p>
                <p className={cn("truncate text-xs", c.unreadCount > 0 ? "text-text-primary" : "text-text-muted")}>
                  {c.lastMine && "You: "}
                  {c.lastBody}
                </p>
              </div>
              {c.unreadCount > 0 && <Badge variant="ice">{c.unreadCount}</Badge>}
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}

function FamilyTab() {
  const router = useRouter();
  const [messages, setMessages] = React.useState<ChatMessage[] | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const lastId = React.useRef(0);

  const poll = React.useCallback(async () => {
    try {
      const res = await getDistrictChat(lastId.current);
      if (res.messages.length > 0) {
        lastId.current = res.messages[res.messages.length - 1].id;
        setMessages((prev) => {
          const seen = new Set((prev ?? []).map((m) => m.id));
          return [...(prev ?? []), ...res.messages.filter((m) => !seen.has(m.id))];
        });
      } else {
        setMessages((prev) => prev ?? []);
      }
      setError(null);
    } catch (err) {
      setError(onAuthError(err, router));
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => poll());
    const id = setInterval(() => {
      if (document.visibilityState === "visible") poll();
    }, POLL_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(id);
    };
  }, [poll]);

  async function send(body: string) {
    try {
      const m = await postDistrictChat(body);
      lastId.current = Math.max(lastId.current, m.id);
      setMessages((prev) => [...(prev ?? []), m]);
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Message not sent");
      return false;
    }
  }

  if (error && !messages) return <ErrorState message={error.message} onRetry={poll} />;
  if (!messages) return <LoadingState rows={3} />;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-text-muted">
        Everyone in your district fights for the same pot tonight. Plan it here.
      </p>
      {messages.length === 0 ? (
        <EmptyState icon={Users} title="The room is quiet" description="Be the first to speak to your family." />
      ) : (
        <Card className="p-3">
          <ChatLog messages={messages} showSender />
        </Card>
      )}
      <div className="sticky bottom-24 bg-background/80 py-2 backdrop-blur">
        <ChatComposer onSend={send} placeholder="Message your family" />
      </div>
    </div>
  );
}

const alertIcon: Record<NotificationKind, typeof Bell> = {
  message: MessageCircle,
  build_complete: Hammer,
  fight_result: Swords,
  turf_result: Flag,
  achievement: Medal,
  streak: Flame,
  trade_sold: ArrowLeftRight,
  mentor: GraduationCap,
  raided: ShieldAlert,
  scout_caught: Eye,
};

function describe(n: GameNotification): { text: string; href?: string } {
  const p = n.payload as Record<string, string | number>;
  switch (n.kind) {
    case "message":
      return { text: `${p.from} sent you a message`, href: `/messages/${encodeURIComponent(String(p.from))}` };
    case "build_complete":
      return { text: `${buildingLabel[p.building as BuildingKey] ?? p.building} reached level ${p.level}`, href: "/hideout" };
    case "fight_result": {
      const r = String(p.result);
      const word = r === "WIN" ? "won" : r === "LOSS" ? "lost" : "drew";
      const delta = Number(p.coinsDelta);
      return {
        text: `You ${word} last night's fight (${delta >= 0 ? "+" : ""}${delta} coins)`,
        href: p.fightId ? `/battle/result/${p.fightId}` : "/battle",
      };
    }
    case "turf_result": {
      const o = String(p.outcome);
      const text =
        o === "WON"
          ? `Your district took the city: +${p.payout} coins`
          : o === "LOST"
            ? "Your district lost the turf war"
            : "No turf war for your district: stake returned";
      return { text, href: "/city" };
    }
    case "achievement":
      return { text: `Achievement unlocked: ${p.title} (+${p.fish} fish, +${p.xp} XP)`, href: "/profile" };
    case "streak":
      return { text: `Day ${p.day} streak claimed: +${p.fish} fish`, href: "/profile" };
    case "trade_sold":
      return { text: `${p.buyer} bought ${p.qty} ${p.good} from you: +${p.fish} fish`, href: `/trade?good=${p.good}` };
    case "mentor":
      return { text: `Mission done: ${p.title} (+${p.fish} fish, +${p.xp} XP)`, href: "/home" };
    case "raided":
      return {
        text: p.lost
          ? `${p.from} raided ${p.hideout} and got away with goods`
          : `${p.from} tried to raid ${p.hideout}. Your muscle threw them out`,
        href: "/raids",
      };
    case "scout_caught":
      return { text: `Your lookouts caught a spy from ${p.from}`, href: "/raids" };
  }
}

function AlertsTab() {
  const router = useRouter();
  const [items, setItems] = React.useState<GameNotification[] | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);

  const load = React.useCallback(async () => {
    try {
      setItems((await getNotifications()).notifications);
      setError(null);
      await markNotificationsRead();
    } catch (err) {
      setError(onAuthError(err, router));
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(frame);
  }, [load]);

  if (error && !items) return <ErrorState message={error.message} onRetry={load} />;
  if (!items) return <LoadingState rows={4} />;
  if (items.length === 0) return <EmptyState icon={Bell} title="Nothing yet" description="Builds, fights and turf wars show up here." />;

  return (
    <Card className="divide-y divide-border overflow-hidden">
      {items.map((n) => {
        const Icon = alertIcon[n.kind] ?? Bell;
        const { text, href } = describe(n);
        const row = (
          <div className={cn("flex items-center gap-3 px-4 py-3", !n.read && "bg-ice/5")}>
            <Icon className={cn("size-4 shrink-0", n.read ? "text-text-muted" : "text-ice")} strokeWidth={1.5} />
            <p className="min-w-0 flex-1 text-sm">{text}</p>
            <span className="text-[10px] tabular-nums text-text-muted">{timeAgo(n.createdAt)}</span>
          </div>
        );
        return href ? (
          <Link key={n.id} href={href} className="block transition-colors duration-200 ease-out-expo hover:bg-surface-elevated">
            {row}
          </Link>
        ) : (
          <div key={n.id}>{row}</div>
        );
      })}
    </Card>
  );
}

function MessagesHub() {
  const router = useRouter();
  const params = useSearchParams();
  const raw = params.get("tab");
  const tab: Tab = raw === "family" || raw === "alerts" ? raw : "inbox";

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold tracking-tighter">MESSAGES</h1>
      </header>
      <Tabs value={tab} onValueChange={(v) => router.replace(`/messages?tab=${v}`, { scroll: false })}>
        <TabsList className="w-full">
          <TabsTrigger value="inbox" className="flex-1">
            <MessageCircle className="size-3.5" /> Inbox
          </TabsTrigger>
          <TabsTrigger value="family" className="flex-1">
            <Users className="size-3.5" /> Family
          </TabsTrigger>
          <TabsTrigger value="alerts" className="flex-1">
            <Bell className="size-3.5" /> Alerts
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "inbox" && <InboxTab />}
      {tab === "family" && <FamilyTab />}
      {tab === "alerts" && <AlertsTab />}
    </main>
  );
}

export default function MessagesPage() {
  return (
    <React.Suspense
      fallback={
        <main className="flex flex-1 flex-col gap-4 px-4 py-6">
          <LoadingState rows={4} />
        </main>
      }
    >
      <MessagesHub />
    </React.Suspense>
  );
}
