"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Crosshair, MessageCircle, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { ApiError, follow, getPlayer, unfollow } from "@/lib/api";
import type { PlayerResponse } from "@/lib/types";
import { bountyText, districtName, friendsText as t, shareText, styleText, titleText } from "@/lib/fa";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { ShareButton } from "@/components/play/share-button";
import { frameClass, nameClass } from "@/lib/style";
import { cn } from "@/lib/utils";

const rankArt = (level: number) => (level >= 20 ? "godfather" : level >= 15 ? "underboss" : level >= 6 ? "capo" : "associate");

export default function PlayerPage() {
  const { username } = useParams<{ username: string }>();
  const name = decodeURIComponent(username);
  const [data, setData] = React.useState<PlayerResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(
    () => getPlayer(name).then(setData, (e) => setError(e instanceof ApiError ? e.message : t.failed)),
    [name]
  );
  React.useEffect(() => {
    void load();
  }, [load]);

  if (error && !data) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={() => { setError(null); void load(); }} />
      </div>
    );
  }
  if (!data) return <div className="m-4 h-80 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;
  const p = data.player;
  const toggle = async () => {
    setBusy(true);
    try {
      if (data.following) await unfollow(p.username);
      else await follow(p.username);
      toast.success(data.following ? t.removed(p.username) : t.added(p.username));
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t.failed);
    } finally {
      setBusy(false);
    }
  };
  const fights = data.h2h.wins + data.h2h.losses + data.h2h.draws;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/friends" back={t.title} title={t.playerTitle} />
      <section className="flex items-center gap-4 rounded-2xl border border-border bg-surface p-4">
        <span className={cn("flex size-24 shrink-0 items-center justify-center rounded-full", frameClass(data.style.frame))}>
          <Art src={`characters/${rankArt(p.level)}`} size={88} />
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn("truncate text-lg font-bold", nameClass(data.style.nameColor))}><bdi>{p.username}</bdi></p>
          {data.title && (
            <p className="text-xs font-semibold text-gold">{titleText.long(data.title.kind, data.title.season)}</p>
          )}
          <p className="text-xs text-text-muted">
            {t.level(p.level)} • {districtName(p.districtName)}
            {p.activeToday && <> • <span className="text-success">{t.activeToday}</span></>}
          </p>
          <p className="text-xs">{t.league(p.league, p.division)} • {t.points(p.seasonPoints)}</p>
          <p className="text-xs text-text-muted">{p.familyName && p.familyTag ? t.family(p.familyName, p.familyTag) : t.noFamily}</p>
          {data.followsMe && !data.me && <p className="mt-1 text-xs text-gold">{t.followsYou}</p>}
        </div>
      </section>

      <section className="grid grid-cols-2 gap-2 text-center text-sm">
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-xs text-text-muted">{t.vsYou}</p>
          <p className="font-bold">{fights > 0 ? t.h2h(data.h2h.wins, data.h2h.losses, data.h2h.draws) : "—"}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-xs text-text-muted">{t.nightTitle}</p>
          <p className="font-bold">{t.nightRecord(data.nightWins, data.nightFights)}</p>
        </div>
      </section>

      {data.bounty > 0 && (
        <Link href="/play/bounties" className="flex items-center gap-2 rounded-xl border border-combat/40 bg-combat/10 p-3 text-sm text-combat">
          <Crosshair className="size-4 shrink-0" aria-hidden /> {bountyText.onHead(data.bounty)}
        </Link>
      )}

      {data.me ? (
        <div className="flex flex-col gap-2">
          <p className="text-center text-sm text-text-muted">{t.you}</p>
          <div className="grid grid-cols-2 gap-2">
            <ShareButton kind="player" label={shareText.shareMe} />
            <Button asChild variant="secondary" className="min-h-11">
              <Link href="/play/style">{styleText.title}</Link>
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant={data.following ? "secondary" : "gold"} className="min-h-11" disabled={busy} onClick={toggle}>
            {data.following ? <UserMinus aria-hidden /> : <UserPlus aria-hidden />} {data.following ? t.unfollow : t.follow}
          </Button>
          <Button asChild variant="secondary" className="min-h-11">
            <Link href={`/play/messages/${encodeURIComponent(p.username)}`}>
              <MessageCircle aria-hidden /> {t.message}
            </Link>
          </Button>
          {data.canBounty && (
            <Button asChild variant="danger" className="col-span-2 min-h-11">
              <Link href={`/play/bounties?tab=place&target=${encodeURIComponent(p.username)}`}>
                <Crosshair aria-hidden /> {bountyText.putBounty}
              </Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
