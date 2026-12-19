"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Crown, Hammer, HandHelping, LogOut, MapPinned, MessageCircle, Search, Siren, Trophy, UserCheck, Users } from "lucide-react";
import { toast } from "sonner";

import {
  ApiError,
  answerFamilyRequest,
  askFamilyHelp,
  cancelFamilyRequest,
  createFamily,
  familySettings,
  getFamilyChat,
  getMyFamily,
  giveFamilyHelp,
  joinFamily,
  kickFromFamily,
  leaveFamily,
  listFamilies,
  postFamilyChat,
  setFamilyRole,
  topFamilies,
} from "@/lib/api";
import type { BuildingKey, ChatLook, FamilyChatMessage, FamilySummary, MyFamily } from "@/lib/types";
import { buildingName, districtName, duration, familyText as t, num } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { FamilyHeist } from "@/components/play/family-heist";
import { FamilyTurf } from "@/components/play/family-turf";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/game/error-state";
import { ChatComposer, ChatLog } from "@/components/game/chat-log";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

export default function FamilyPage() {
  const [mine, setMine] = React.useState<MyFamily | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(() => getMyFamily().then(setMine, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  if (error && !mine) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={() => { setError(null); void load(); }} />
      </div>
    );
  }
  if (!mine) return <div className="m-4 h-96 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={mine.family ? `${mine.family.name}` : t.title} sub={mine.family ? mine.family.motto || t.sub : t.sub} />
      {mine.family ? <InFamily mine={mine} setMine={setMine} reload={load} /> : <NoFamily mine={mine} setMine={setMine} reload={load} />}
    </div>
  );
}

// ---------- Not in a family ----------

function NoFamily({ mine, setMine, reload }: { mine: MyFamily; setMine: (m: MyFamily) => void; reload: () => void }) {
  const [list, setList] = React.useState<FamilySummary[] | null>(null);
  const [q, setQ] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);

  React.useEffect(() => {
    const id = window.setTimeout(() => {
      listFamilies(q.trim()).then((r) => setList(r.families), () => setList([]));
    }, 250);
    return () => window.clearTimeout(id);
  }, [q]);

  const join = async (f: FamilySummary) => {
    setBusy(f.id);
    try {
      const r = await joinFamily(f.id);
      toast.success(r.joined ? t.joined : t.requested);
      if (r.joined) reload();
      else setList((l) => l?.map((x) => (x.id === f.id ? { ...x, requested: true } : x)) ?? l);
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(null);
    }
  };
  const cancel = async (f: FamilySummary) => {
    setBusy(f.id);
    try {
      await cancelFamilyRequest(f.id);
      setList((l) => l?.map((x) => (x.id === f.id ? { ...x, requested: false } : x)) ?? l);
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <section className="rounded-2xl border border-gold/30 bg-gold/5 p-3 text-sm">
        <h2 className="mb-1 font-bold">{t.whyTitle}</h2>
        <ul className="list-disc ps-5 text-text-muted">
          {t.why.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-bold">{t.listTitle}</h2>
        <label className="relative">
          <span className="sr-only">{t.search}</span>
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" aria-hidden />
          <Input id="family-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.search} className="min-h-11 ps-9 text-base" />
        </label>
        {!list ? (
          <div className="h-32 animate-pulse rounded-xl bg-surface" />
        ) : list.length === 0 ? (
          <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.empty}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.map((f) => {
              const full = f.members >= f.maxMembers;
              return (
                <li key={f.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3">
                  <TagBadge tag={f.tag} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{f.name}</p>
                    <p className="text-xs text-text-muted">
                      {t.members(f.members, f.maxMembers)} • {t.week(f.weekScore)} • {f.open ? t.open : t.closed}
                    </p>
                    {f.motto && <p className="truncate text-xs">{f.motto}</p>}
                  </div>
                  {f.requested ? (
                    <Button variant="secondary" className="min-h-11 shrink-0" disabled={busy === f.id} onClick={() => cancel(f)}>
                      {t.cancel}
                    </Button>
                  ) : (
                    <Button variant="gold" className="min-h-11 shrink-0" disabled={full || busy === f.id} onClick={() => join(f)}>
                      {f.open ? t.join : t.ask}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <CreateForm mine={mine} setMine={setMine} />
      <TopFamilies />
    </>
  );
}

function CreateForm({ mine, setMine }: { mine: MyFamily; setMine: (m: MyFamily) => void }) {
  const { refresh } = useShell();
  const [name, setName] = React.useState("");
  const [tag, setTag] = React.useState("");
  const [motto, setMotto] = React.useState("");
  const [open, setOpen] = React.useState(true);
  const [busy, setBusy] = React.useState(false);

  if (!mine.canFound) {
    return <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.createLocked(mine.foundLevel)}</p>;
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const m = await createFamily({ name: name.trim(), tag: tag.trim(), motto: motto.trim(), open });
      toast.success(t.created);
      setMine(m);
      refresh();
    } catch (err) {
      toast.error(msg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
      <h2 className="text-sm font-bold">{t.createTitle}</h2>
      <label className="flex flex-col gap-1 text-xs">
        {t.name}
        <Input id="family-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} minLength={3} required className="min-h-11 text-base" />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        {t.tag}
        <Input id="family-tag" value={tag} onChange={(e) => setTag(e.target.value)} maxLength={4} minLength={2} required className="min-h-11 text-base" />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        {t.motto}
        <Input id="family-motto" value={motto} onChange={(e) => setMotto(e.target.value)} maxLength={120} className="min-h-11 text-base" />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input id="family-open" type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} className="size-5 accent-[var(--color-gold)]" />
        {t.openLabel}
      </label>
      <Button type="submit" variant="gold" className="min-h-11" disabled={busy}>
        {t.create}
      </Button>
    </form>
  );
}

function TagBadge({ tag }: { tag: string }) {
  return (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-gold/10 text-xs font-bold text-gold">
      <bdi>{tag}</bdi>
    </span>
  );
}

function TopFamilies({ highlight }: { highlight?: string }) {
  const [list, setList] = React.useState<FamilySummary[] | null>(null);
  React.useEffect(() => {
    topFamilies().then((r) => setList(r.families), () => setList([]));
  }, []);
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-center gap-2 text-sm font-bold">
        <Trophy className="size-4 text-gold" aria-hidden /> {t.topTitle}
      </h2>
      <p className="text-xs text-text-muted">{t.scoreNote}</p>
      {!list ? (
        <div className="h-24 animate-pulse rounded-xl bg-surface" />
      ) : (
        <ol className="flex flex-col gap-1">
          {list.slice(0, 20).map((f, i) => (
            <li
              key={f.id}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-xl border px-3 text-sm",
                f.id === highlight ? "border-gold bg-gold/10" : "border-border bg-surface"
              )}
            >
              <bdi className="w-6 shrink-0 text-center font-bold tabular-nums">{num(i + 1)}</bdi>
              <span className="min-w-0 flex-1 truncate">
                {f.name} <span className="text-text-muted">[<bdi>{f.tag}</bdi>] • {districtName(f.districtName)}</span>
              </span>
              <bdi className="shrink-0 tabular-nums text-gold">{num(f.weekScore)}</bdi>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// ---------- In a family ----------

type Tab = "members" | "chat" | "help" | "heist" | "turf" | "requests" | "top";

function InFamily({ mine, setMine, reload }: { mine: MyFamily; setMine: (m: MyFamily) => void; reload: () => void }) {
  const router = useRouter();
  const params = useSearchParams();
  const f = mine.family!;
  const officer = mine.perms ? mine.perms.includes("requests") : mine.role === "BOSS" || mine.role === "UNDERBOSS";
  const tabs: { key: Tab; label: string; icon: typeof Users; badge?: number }[] = [
    { key: "members", label: t.tabs.members, icon: Users },
    { key: "chat", label: t.tabs.chat, icon: MessageCircle },
    { key: "help", label: t.tabs.help, icon: HandHelping, badge: mine.help.filter((h) => !h.mine && !h.helped).length },
    { key: "heist", label: t.tabs.heist, icon: Siren },
    { key: "turf", label: t.tabs.turf, icon: MapPinned, badge: (mine.pacts ?? []).filter((p) => p.incoming && p.status === "PENDING").length },
    ...(officer ? [{ key: "requests" as Tab, label: t.tabs.requests, icon: UserCheck, badge: mine.requests.length }] : []),
    { key: "top", label: t.tabs.top, icon: Trophy },
  ];
  const tab = (tabs.find((x) => x.key === params.get("tab"))?.key ?? "members") as Tab;
  const setTab = (k: Tab) => router.replace(`/play/family?tab=${k}`, { scroll: false });

  return (
    <>
      <section className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3">
        <TagBadge tag={f.tag} />
        <div className="min-w-0 flex-1 text-xs text-text-muted">
          <p>
            {districtName(f.districtName)} • {t.members(f.members, f.maxMembers)}
          </p>
          <p>
            {t.week(f.weekScore)}
            {mine.rank > 0 && <> • <span className="text-gold">{t.rank(mine.rank)}</span></>}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-gold/15 px-2 py-1 text-xs text-gold">{t.role[mine.role ?? "MEMBER"]}</span>
      </section>

      <div role="tablist" aria-label={t.title} className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-surface p-1">
        {tabs.map((x) => (
          <button
            key={x.key}
            role="tab"
            type="button"
            aria-selected={tab === x.key}
            onClick={() => setTab(x.key)}
            className={cn(
              "relative flex min-h-11 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-xs",
              tab === x.key ? "bg-gold text-on-gold font-semibold" : "text-text-muted hover:text-text-primary"
            )}
          >
            <x.icon className="size-4" aria-hidden /> {x.label}
            {!!x.badge && <span className="absolute -top-1 end-0 rounded-full bg-combat px-1.5 text-[10px] text-white"><bdi>{num(x.badge)}</bdi></span>}
          </button>
        ))}
      </div>

      {tab === "members" && <Members mine={mine} setMine={setMine} reload={reload} />}
      {tab === "chat" && <FamilyChat />}
      {tab === "help" && <Help mine={mine} setMine={setMine} reload={reload} />}
      {tab === "heist" && <FamilyHeist />}
      {tab === "turf" && <FamilyTurf mine={mine} setMine={setMine} />}
      {tab === "requests" && officer && <Requests mine={mine} setMine={setMine} />}
      {tab === "top" && <TopFamilies highlight={f.id} />}
    </>
  );
}

function Members({ mine, setMine, reload }: { mine: MyFamily; setMine: (m: MyFamily) => void; reload: () => void }) {
  const [busy, setBusy] = React.useState(false);
  const [motto, setMotto] = React.useState(mine.family!.motto);
  const [open, setOpen] = React.useState(mine.family!.open);
  const [confirm, setConfirm] = React.useState<string | null>(null);
  const boss = mine.role === "BOSS";
  const canKick = mine.perms ? mine.perms.includes("kick") : boss || mine.role === "UNDERBOSS";
  const canSettings = mine.perms ? mine.perms.includes("settings") : boss || mine.role === "UNDERBOSS";
  const officer = canKick || boss;

  const act = async (fn: () => Promise<MyFamily>, ok?: string) => {
    setBusy(true);
    try {
      setMine(await fn());
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {mine.members.map((m) => (
          <li key={m.username} className={cn("flex flex-col gap-2 rounded-xl border p-3", m.me ? "border-gold/50 bg-gold/5" : "border-border bg-surface")}>
            <div className="flex items-center gap-3">
              {m.role === "BOSS" ? <Crown className="size-5 shrink-0 text-gold" aria-hidden /> : <Users className="size-5 shrink-0 text-text-muted" aria-hidden />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  <Link href={`/play/player/${encodeURIComponent(m.username)}`} className="hover:underline">
                    <bdi>{m.username}</bdi>
                  </Link>{" "}
                  {m.me && <span className="text-xs text-text-muted">({t.you})</span>}
                </p>
                <p className="text-xs text-text-muted">
                  {t.role[m.role]} • {t.levelOf(m.level)} • {t.week(m.weekScore)}
                </p>
              </div>
            </div>
            {!m.me && officer && m.role !== "BOSS" && (boss || m.role === "MEMBER") && (
              <div className="flex flex-wrap gap-2">
                {boss && (
                  <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-2 text-xs">
                    <span className="text-text-muted">{t.setRole}</span>
                    <select
                      className="min-h-9 rounded-md bg-background px-1 text-xs"
                      value={m.role}
                      disabled={busy}
                      onChange={(e) => act(() => setFamilyRole(m.username, e.target.value))}
                    >
                      {(["UNDERBOSS", "RECRUITER", "DIPLOMAT", "MEMBER"] as const).map((r) => (
                        <option key={r} value={r}>
                          {t.role[r]} · {t.roleAbout[r]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {boss && (
                  <Button size="sm" variant="secondary" className="min-h-11" disabled={busy} onClick={() => act(() => setFamilyRole(m.username, "BOSS"))}>
                    {t.makeBoss}
                  </Button>
                )}
                {!canKick ? null : confirm === m.username ? (
                  <Button size="sm" variant="danger" className="min-h-11" disabled={busy} onClick={() => act(() => kickFromFamily(m.username))}>
                    {t.kickConfirm(m.username)}
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" className="min-h-11 text-danger" onClick={() => setConfirm(m.username)}>
                    {t.kick}
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>

      {canSettings && (
        <form
          className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => familySettings(open, motto.trim()), t.saved);
          }}
        >
          <h3 className="text-sm font-bold">{t.settings}</h3>
          <label className="flex flex-col gap-1 text-xs">
            {t.motto}
            <Input id="family-motto-edit" value={motto} onChange={(e) => setMotto(e.target.value)} maxLength={120} className="min-h-11 text-base" />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input id="family-open-edit" type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} className="size-5" />
            {t.openLabel}
          </label>
          <Button type="submit" variant="secondary" className="min-h-11" disabled={busy}>
            {t.save}
          </Button>
        </form>
      )}

      {confirm === "__leave" ? (
        <Button
          variant="danger"
          className="min-h-11"
          disabled={busy}
          onClick={() => act(() => leaveFamily(), t.left).then(reload)}
        >
          <LogOut aria-hidden /> {t.leaveConfirm}
        </Button>
      ) : (
        <Button variant="ghost" className="min-h-11 text-danger" onClick={() => (boss && mine.members.length > 1 ? toast.error(t.bossLeave) : setConfirm("__leave"))}>
          <LogOut aria-hidden /> {t.leave}
        </Button>
      )}
    </div>
  );
}

function Help({ mine, setMine, reload }: { mine: MyFamily; setMine: (m: MyFamily) => void; reload: () => void }) {
  const { refresh } = useShell();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const askedMine = mine.help.some((h) => h.mine);

  const ask = async () => {
    setBusy("ask");
    try {
      setMine(await askFamilyHelp());
      toast.success(t.askedHelp);
    } catch (e) {
      toast.error(e instanceof ApiError && e.code === "NO_BUILD" ? t.noBuild : msg(e));
    } finally {
      setBusy(null);
    }
  };
  const help = async (id: string) => {
    setBusy(id);
    try {
      const r = await giveFamilyHelp(id);
      toast.success(t.helpDone(r.cutSeconds, r.rewardFish));
      if (r.rewardFish) refresh();
      reload();
    } catch (e) {
      toast.error(msg(e));
      reload();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {!askedMine && (
        <div className="flex flex-col gap-1">
          <Button variant="gold" className="min-h-11" disabled={busy === "ask"} onClick={ask}>
            <Hammer aria-hidden /> {t.askHelp}
          </Button>
          <p className="text-xs text-text-muted">{t.askHelpNote}</p>
        </div>
      )}
      <p className="text-xs text-text-muted">{t.helpsToday(mine.helpsToday, mine.helpRewardsPerDay, mine.helpRewardFish)}</p>
      <h3 className="text-sm font-bold">{t.helpList}</h3>
      {mine.help.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.noHelp}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {mine.help.map((h) => (
            <li key={h.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3">
              <Hammer className="size-5 shrink-0 text-ice" aria-hidden />
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate">{t.helpBuilding(h.username, buildingName[h.building as BuildingKey] ?? h.building, h.level)}</p>
                <p className="text-xs text-text-muted">
                  <bdi className="tabular-nums">{duration(Math.max(0, (Date.parse(h.finishesAt) - now) / 1000))}</bdi> • {t.helps(h.helps, h.maxHelps)}
                </p>
              </div>
              {!h.mine && (
                <Button variant={h.helped ? "secondary" : "gold"} className="min-h-11 shrink-0" disabled={h.helped || busy === h.id} onClick={() => help(h.id)}>
                  {h.helped ? t.helped : t.helpOne}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Requests({ mine, setMine }: { mine: MyFamily; setMine: (m: MyFamily) => void }) {
  const [busy, setBusy] = React.useState(false);
  if (mine.requests.length === 0) return <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.noRequests}</p>;
  const answer = async (name: string, ok: boolean) => {
    setBusy(true);
    try {
      setMine(await answerFamilyRequest(name, ok));
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ul className="flex flex-col gap-2">
      {mine.requests.map((r) => (
        <li key={r.username} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3">
          <div className="min-w-0 flex-1 text-sm">
            <p className="truncate font-semibold"><bdi>{r.username}</bdi></p>
            <p className="text-xs text-text-muted">{t.levelOf(r.level)}</p>
          </div>
          <Button variant="gold" className="min-h-11" disabled={busy} onClick={() => answer(r.username, true)}>
            {t.accept}
          </Button>
          <Button variant="secondary" className="min-h-11" disabled={busy} onClick={() => answer(r.username, false)}>
            {t.decline}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function FamilyChat() {
  const [messages, setMessages] = React.useState<FamilyChatMessage[] | null>(null);
  const [looks, setLooks] = React.useState<Record<string, ChatLook>>({});
  const lastId = React.useRef(0);
  const poll = React.useCallback(async () => {
    try {
      const r = await getFamilyChat(lastId.current);
      if (r.looks) setLooks((prev) => ({ ...prev, ...r.looks }));
      if (r.messages.length) lastId.current = r.messages[r.messages.length - 1].id;
      setMessages((prev) => {
        const seen = new Set((prev ?? []).map((m) => m.id));
        return [...(prev ?? []), ...r.messages.filter((m) => !seen.has(m.id))];
      });
    } catch {
      setMessages((prev) => prev ?? []);
    }
  }, []);
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => void poll());
    const id = window.setInterval(() => document.visibilityState === "visible" && void poll(), 10_000);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(id);
    };
  }, [poll]);

  const send = async (body: string) => {
    try {
      const m = await postFamilyChat(body);
      lastId.current = Math.max(lastId.current, m.id);
      setMessages((prev) => [...(prev ?? []), m]);
      return true;
    } catch (e) {
      toast.error(msg(e));
      return false;
    }
  };

  if (!messages) return <div className="h-40 animate-pulse rounded-xl bg-surface" />;
  return (
    <div className="flex flex-col gap-3">
      {messages.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.chatEmpty}</p>
      ) : (
        <div className="rounded-xl border border-border bg-surface p-3">
          <ChatLog messages={messages.map((m) => ({ ...m, read: true }))} showSender looks={looks} />
        </div>
      )}
      <div className="sticky bottom-24 bg-background/80 py-2 backdrop-blur">
        <ChatComposer onSend={send} placeholder={t.chatPlaceholder} />
      </div>
    </div>
  );
}
