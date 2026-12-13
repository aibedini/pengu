"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MessageCircle, UserPlus, UserMinus, Flame, Heart } from "lucide-react";
import { toast } from "sonner";

import { ApiError, follow, getFriends, unfollow } from "@/lib/api";
import type { FriendsResponse } from "@/lib/types";
import { friendsText as t, num } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";
import { PlayerRow } from "@/components/play/player-row";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

export default function FriendsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = params.get("tab") === "rivals" ? "rivals" : "friends";
  const [data, setData] = React.useState<FriendsResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);

  const load = React.useCallback(() => getFriends().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const add = async (username: string) => {
    if (!username) return;
    setBusy(username);
    try {
      await follow(username);
      toast.success(t.added(username));
      setName("");
      await load();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(null);
    }
  };
  const remove = async (username: string) => {
    setBusy(username);
    try {
      await unfollow(username);
      toast.success(t.removed(username));
      await load();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(null);
    }
  };

  if (error && !data) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={() => { setError(null); void load(); }} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />
      <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1">
        {(["friends", "rivals"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => router.replace(`/play/friends?tab=${k}`, { scroll: false })}
            className={cn("flex min-h-11 items-center justify-center gap-1 rounded-lg text-sm", tab === k ? "bg-gold text-on-gold font-semibold" : "text-text-muted")}
          >
            {k === "friends" ? <Heart className="size-4" aria-hidden /> : <Flame className="size-4" aria-hidden />} {t.tabs[k]}
          </button>
        ))}
      </div>

      {!data ? (
        <div className="h-60 animate-pulse rounded-2xl bg-surface" aria-busy="true" />
      ) : tab === "friends" ? (
        <>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void add(name.trim());
            }}
          >
            <label className="flex-1">
              <span className="sr-only">{t.add}</span>
              <Input id="friend-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t.add} className="min-h-11 text-base" dir="auto" />
            </label>
            <Button type="submit" variant="gold" className="min-h-11" disabled={!name.trim() || busy !== null}>
              <UserPlus aria-hidden /> {t.addBtn}
            </Button>
          </form>
          <p className="text-xs text-text-muted">{t.followers(data.followers)}</p>
          {data.friends.length === 0 ? (
            <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.none}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {data.friends.map((f) => (
                <PlayerRow key={f.username} p={f} h2h={f.h2h} extra={f.mutual ? t.mutual : undefined}>
                  <Button asChild size="icon" variant="secondary" className="size-11 shrink-0" aria-label={t.message}>
                    <Link href={`/play/messages/${encodeURIComponent(f.username)}`}>
                      <MessageCircle aria-hidden />
                    </Link>
                  </Button>
                  <Button size="icon" variant="ghost" className="size-11 shrink-0 text-danger" aria-label={t.unfollow} disabled={busy === f.username} onClick={() => remove(f.username)}>
                    <UserMinus aria-hidden />
                  </Button>
                </PlayerRow>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <p className="text-xs text-text-muted">{t.rivalsNote}</p>
          {data.rivals.length === 0 ? (
            <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.noRivals}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {data.rivals.map((r) => (
                <PlayerRow key={r.username} p={r} h2h={r.h2h} extra={t.lastNight(r.lastNight)}>
                  <span className="shrink-0 rounded-lg bg-combat/15 px-2 py-1 text-xs font-bold text-combat">
                    <bdi>
                      {num(r.h2h.wins)}–{num(r.h2h.losses)}
                    </bdi>
                  </span>
                  {!r.following && (
                    <Button size="icon" variant="secondary" className="size-11 shrink-0" aria-label={t.follow} disabled={busy === r.username} onClick={() => add(r.username)}>
                      <UserPlus aria-hidden />
                    </Button>
                  )}
                </PlayerRow>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
