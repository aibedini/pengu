"use client";

/** Messages, district chat and alerts, shared by the classic page and the /play pages. */

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftRight,
  Eye,
  GraduationCap,
  ShieldAlert, Bell, Hammer, Medal, MessageCircle, Flame, Swords, Flag, Users, Inbox, Crosshair, Siren } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  getConversations,
  getDistrictChat,
  getNotifications,
  markNotificationsRead,
  postDistrictChat,
} from "@/lib/api";
import type { ChatMessage, Conversation, GameNotification, NotificationKind, ChatLook } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ChatComposer, ChatLog } from "@/components/game/chat-log";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { buildingLabel } from "@/components/game/goods";
import type { BuildingKey, GoodKey } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ago, dateTimeFa, duration, goodName, goodsList, medalText, mentorName, mentorStep, num, signed } from "@/lib/fa";

const POLL_MS = 5000;

/** The page also runs inside the /play shell; stay under whichever prefix we are in. */
export function messagesBase(pathname: string) {
  return pathname.startsWith("/play") ? "/play/messages" : "/messages";
}

function onAuthError(err: unknown, router: ReturnType<typeof useRouter>): ApiError | null {
  if (err instanceof ApiError && err.status === 401) {
    router.replace("/dev-login");
    return null;
  }
  return err instanceof ApiError ? err : new ApiError(0, "NETWORK");
}

function timeAgo(iso: string) {
  return ago(iso);
}

export function InboxTab() {
  const router = useRouter();
  const pathname = usePathname();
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
          if (name) router.push(`${messagesBase(pathname)}/${encodeURIComponent(name)}`);
        }}
      >
        <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="اسم بازیکن" aria-label="اسم بازیکن" />
        <Button type="submit" variant="secondary" disabled={!to.trim()}>
          بنویس
        </Button>
      </form>
      {convs.length === 0 ? (
        <EmptyState icon={Inbox} title="هنوز پیامی نداری" description="اسم یه بازیکن رو بنویس و بهش پیام بده، یا تو گپ محله با هم‌محله‌ای‌ها حرف بزن." />
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {convs.map((c) => (
            <Link
              key={c.peer}
              href={`${messagesBase(pathname)}/${encodeURIComponent(c.peer)}`}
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
                  {c.lastMine && "خودت: "}
                  {c.lastBody}
                </p>
              </div>
              {c.unreadCount > 0 && <Badge variant="ice">{num(c.unreadCount)}</Badge>}
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}

export function FamilyTab() {
  const router = useRouter();
  const [messages, setMessages] = React.useState<ChatMessage[] | null>(null);
  const [looks, setLooks] = React.useState<Record<string, ChatLook>>({});
  const [error, setError] = React.useState<ApiError | null>(null);
  const lastId = React.useRef(0);

  const poll = React.useCallback(async () => {
    try {
      const res = await getDistrictChat(lastId.current);
      if (res.looks) setLooks((prev) => ({ ...prev, ...res.looks }));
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
      toast.error(err instanceof ApiError ? err.message : "پیامت نرفت. دوباره بفرست.");
      return false;
    }
  }

  if (error && !messages) return <ErrorState message={error.message} onRetry={poll} />;
  if (!messages) return <LoadingState rows={3} />;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-text-muted">
        امشب همه‌ی محله سر یه پول می‌جنگن. نقشه‌تون رو اینجا بچینین.
      </p>
      {messages.length === 0 ? (
        <EmptyState icon={Users} title="هنوز کسی چیزی نگفته" description="تو اولین نفر باش و یه سلام بده." />
      ) : (
        <Card className="p-3">
          <ChatLog messages={messages} showSender looks={looks} />
        </Card>
      )}
      <div className="sticky bottom-24 bg-background/80 py-2 backdrop-blur">
        <ChatComposer onSend={send} placeholder="به هم‌محله‌ای‌ها بگو…" />
      </div>
    </div>
  );
}

export const alertIcon: Record<NotificationKind, typeof Bell> = {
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
  sabotaged: Eye,
  opponent_ready: Swords,
  rivalry_request: Flame,
  rivalry_accepted: Flame,
  season_reward: Medal,
  family_request: Users,
  family_joined: Users,
  family_kicked: Users,
  family_help: Hammer,
  friend_followed: Users,
  bounty_placed: Crosshair,
  bounty_claimed: Crosshair,
  bounty_paid: Crosshair,
  bounty_expired: Crosshair,
  bounty_defended: Crosshair,
  family_jailed: Siren,
  heist_planned: Siren,
  heist_done: Siren,
  bailed: Siren,
  admin_gift: Medal,
  muted: ShieldAlert,
  renamed_by_admin: ShieldAlert,
  family_kicked_admin: Users,
  lock_soon: Swords,
  storage_full: ShieldAlert,
  energy_full: Flame,
  streak_risk: Flame,
  chest_ready: Medal,
  boss_spawned: Swords,
  boss_defeated: Medal,
  pact_request: Users,
  pact_accepted: Users,
  pact_ended: Users,
  expedition_back: Medal,
  comeback_gift: Medal,
};

export function describe(n: GameNotification): { text: string; href?: string } {
  const p = n.payload as Record<string, string | number>;
  switch (n.kind) {
    case "message":
      return { text: `${p.from} بهت پیام داد`, href: `/messages/${encodeURIComponent(String(p.from))}` };
    case "build_complete":
      return { text: `${buildingLabel[p.building as BuildingKey] ?? p.building} رسید به سطح ${num(Number(p.level))}`, href: "/hideout" };
    case "fight_result": {
      const r = String(p.result);
      const word = r === "WIN" ? "بردی" : r === "LOSS" ? "باختی" : "مساوی کردی";
      const delta = Number(p.coinsDelta);
      if (p.practice) {
        return {
          text: `دعوای تمرینی دیشب رو ${word} (${num(Number(p.fish))} ماهی)`,
          href: p.fightId ? `/battle/result/${p.fightId}` : "/battle",
        };
      }
      return {
        text: `دعوای دیشب رو ${word} (${signed(delta)} سکه)`,
        href: p.fightId ? `/battle/result/${p.fightId}` : "/battle",
      };
    }
    case "turf_result": {
      const o = String(p.outcome);
      const text =
        o === "WON"
          ? `محله‌ت شهر رو گرفت! ${num(Number(p.payout))} سکه گیرت اومد`
          : o === "LOST"
            ? "محله‌ت جنگ محله‌ها رو باخت"
            : "محله‌ت امشب جنگ نداشت، سکه‌هات برگشت";
      return { text, href: "/city" };
    }
    case "achievement":
      return { text: `مدال تازه گرفتی: ${medalText(String(p.key), String(p.title)).title} (${num(Number(p.fish))} ماهی و ${num(Number(p.xp))} امتیاز)`, href: "/profile" };
    case "streak":
      return { text: `جایزه‌ی روز ${num(Number(p.day))} رو گرفتی: ${num(Number(p.fish))} ماهی`, href: "/profile" };
    case "trade_sold":
      return { text: `${p.buyer} ازت ${num(Number(p.qty))} تا ${goodName[p.good as GoodKey] ?? p.good} خرید. ${num(Number(p.fish))} ماهی گیرت اومد`, href: `/trade?good=${p.good}` };
    case "mentor":
      return { text: `${mentorName}: «${mentorStep({ key: String(p.key), title: String(p.title) }).title}» تموم شد (${num(Number(p.fish))} ماهی و ${num(Number(p.xp))} امتیاز)`, href: "/home" };
    case "raided":
      return {
        text: p.lost
          ? `${p.from} به ${p.hideout} دستبرد زد و جنس برد`
          : `${p.from} خواست به ${p.hideout} دستبرد بزنه، قلدرهات بیرونش کردن`,
        href: "/raids",
      };
    case "scout_caught":
      return { text: `دیده‌بان‌هات یه جاسوس از طرف ${p.from} گرفتن`, href: "/raids" };
    case "sabotaged":
      return { text: `آدمای ${p.from} تو مخفیگاهت خرابکاری کردن و دفاعت یه ساعت ضعیف‌تره`, href: "/raids" };
    case "opponent_ready":
      return { text: "حریف امشبت معلوم شد. برو ببینش و نقشه‌ات رو بچین", href: "/battle/plan" };
    case "rivalry_request":
      return { text: `${p.from} ازت حساب‌کشی می‌خواد. قبول می‌کنی؟`, href: "/war" };
    case "season_reward":
      return { text: `فصل ${num(Number(p.season))} تموم شد و جایزه‌ات آماده‌ست. بیا بگیرش`, href: "/season" };
    case "friend_followed":
      return { text: `${p.from} رفیقت شد`, href: `/players/${encodeURIComponent(String(p.from))}` };
    case "bounty_placed":
      return { text: `یکی رو سرت جایزه گذاشت. حالا ${num(Number(p.fish))} ماهی رو سرته. نقشه‌ت رو محکم کن`, href: "/battle/plan" };
    case "bounty_claimed":
      return { text: `${p.hunter} شکستت داد و ${num(Number(p.fish))} ماهی جایزه‌ی سرت رو برد`, href: "/bounties" };
    case "bounty_paid":
      return { text: `${p.hunter} ${p.target} رو شکست داد و جایزه‌ای که گذاشته بودی رو برد`, href: "/bounties?tab=mine" };
    case "bounty_expired":
      return { text: `کسی ${p.target} رو شکار نکرد. ${num(Number(p.fish))} ماهی‌ات برگشت`, href: "/bounties?tab=mine" };
    case "bounty_defended":
      return { text: `${p.hunter} اومد جایزه‌ی سرت رو ببره، ولی تو بردی`, href: "/bounties" };
    case "heist_planned":
      return { text: `${p.from} یه سرقت چیده. برو یه نقش بگیر`, href: "/family?tab=heist" };
    case "heist_done":
      return {
        text: p.success ? `سرقت جواب داد! ${num(Number(p.fish))} ماهی سهم تو شد` : "سرقت لو رفت؛ دست خالی برگشتین",
        href: "/family?tab=heist",
      };
    case "family_jailed":
      return { text: `پلیس ${p.who} رو گرفت. اگه بخوای می‌تونی وثیقه‌ش رو بدی`, href: "/jobs" };
    case "bailed":
      return { text: `${p.from} ${num(Number(p.fish))} ماهی وثیقه داد و آزادت کرد`, href: "/jobs" };
    case "family_request":
      return { text: `${p.from} می‌خواد بیاد تو باندت`, href: "/family" };
    case "family_joined":
      return { text: `${p.who} اومد تو باند ${p.family}`, href: "/family" };
    case "family_kicked":
      return { text: "از باندت بیرونت کردن", href: "/family" };
    case "family_help":
      return { text: `${p.from} کمکت کرد؛ ساختت ${duration(Number(p.seconds))} زودتر تموم می‌شه`, href: "/hideout" };
    case "rivalry_accepted":
      return { text: `${p.from} حساب‌کشی رو قبول کرد. شب بعد روبه‌روی هم هستین`, href: "/war" };
    case "admin_gift": {
      const goods = (n.payload as { goods?: Record<string, number> }).goods ?? {};
      return { text: `از طرف تیم بازی برات ${goodsList(goods)} رسید`, href: "/hideout" };
    }
    case "muted":
      return { text: p.until ? `تا ${dateTimeFa(String(p.until))} نمی‌تونی پیام بفرستی${p.note ? `: ${p.note}` : ""}` : `فعلاً نمی‌تونی پیام بفرستی${p.note ? `: ${p.note}` : ""}` };
    case "renamed_by_admin":
      return { text: `تیم بازی اسمت رو کرد «${p.username}». اسم قبلی با قانون‌های بازی جور نبود` };
    case "family_kicked_admin":
      return { text: "تیم بازی تو رو از باندت بیرون آورد", href: "/family" };
    case "lock_soon":
      return { text: "۱۰ دقیقه تا قفل نبرد مونده. اگه می‌خوای نقشه‌ت رو عوض کنی الان وقتشه", href: "/battle/plan" };
    case "storage_full":
      return { text: `انبارت پر شده و دیگه ${goodName[p.good as GoodKey] ?? "جنس"} جا نمی‌گیره. خرجش کن یا انبار رو بزرگ کن`, href: "/hideout" };
    case "energy_full":
      return { text: "انرژیت پره. برو سراغ کار خلاف تا هدر نره", href: "/jobs" };
    case "streak_risk":
      return { text: "امروز هنوز جایزه‌ی روزانه‌ت رو نگرفتی. بگیرش تا روزشمارت نپره", href: "/home" };
    case "chest_ready":
      return { text: "صندوق رایگان امروزت آماده‌ست", href: "/play/chest" };
    case "boss_spawned":
      return { text: "رئیس این هفته‌ی محله پیداش شد. با هم‌محله‌ای‌ها بزنیدش", href: "/play/boss" };
    case "boss_defeated":
      return { text: `رئیس محله زمین خورد! ${num(Number(p.fish))} ماهی سهم تو شد`, href: "/play/boss" };
    case "pact_request":
      return { text: `باند ${p.family} می‌خواد با باندت پیمان ببنده`, href: "/family" };
    case "pact_ended":
      return { text: `باند ${p.family} پیمانش رو با شما شکست`, href: "/family" };
    case "pact_accepted":
      return { text: `باند ${p.family} پیمان رو قبول کرد. دیگه به هم دستبرد نمی‌زنید`, href: "/family" };
    case "expedition_back":
      return { text: "پنگوئنت از سفر برگشت. بیا سوغاتی‌ش رو بگیر", href: "/play/expeditions" };
    case "comeback_gift":
      return { text: `خوش برگشتی! ${num(Number(p.fish))} ماهی هدیه‌ی برگشتت رو گرفتی`, href: "/home" };
    default:
      return { text: "یه خبر تازه داری" };
  }
}

export function AlertsTab() {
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
  if (items.length === 0) return <EmptyState icon={Bell} title="فعلاً خبری نیست" description="هر وقت ساختمونی تموم بشه، دعوا کنی یا محله‌ها بجنگن، اینجا خبرش میاد." />;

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

