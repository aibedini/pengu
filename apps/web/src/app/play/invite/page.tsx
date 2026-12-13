"use client";

import * as React from "react";
import { Check, Copy, Gift, Lock, Share2 } from "lucide-react";
import { toast } from "sonner";

import { ApiError, claimInvite, getInvite } from "@/lib/api";
import type { InviteResponse } from "@/lib/types";
import { inviteText as t, styleText } from "@/lib/fa";
import { inviteLink } from "@/lib/style";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

export default function InvitePage() {
  const shell = useShell();
  const [data, setData] = React.useState<InviteResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => getInvite().then(setData, (e) => setError(msg(e))), []);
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

  const link = inviteLink(data.code);
  const copy = async () => {
    await navigator.clipboard.writeText(link);
    toast.success(t.copied);
  };
  const share = async () => {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: t.title, url: link });
        return;
      } catch {
        // fall back to copying
      }
    }
    await copy();
  };
  const claim = async () => {
    setBusy(true);
    try {
      const r = await claimInvite();
      toast.success(t.claimedToast(r.fish));
      shell.refresh();
      await load();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />

      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
        <p className="text-xs text-text-muted">{t.code}</p>
        <p className="text-center font-mono text-2xl font-bold tracking-[0.3em] text-gold" dir="ltr">{data.code}</p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" className="min-h-11" onClick={copy}>
            <Copy aria-hidden /> {t.copy}
          </Button>
          <Button variant="gold" className="min-h-11" onClick={share}>
            <Share2 aria-hidden /> {t.share}
          </Button>
        </div>
      </section>

      {data.canClaim && (
        <Button variant="gold" size="lg" className="h-12" disabled={busy} onClick={claim}>
          <Gift aria-hidden /> {t.claim(data.claimableFish)}
        </Button>
      )}

      <section aria-label={t.ladder} className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold">{t.ladder}</h2>
          <span className="text-xs text-text-muted">{t.active(data.active)}</span>
        </div>
        <ol className="flex flex-col gap-2">
          {data.tiers.map((tier) => (
            <li
              key={tier.need}
              className={cn(
                "flex items-center gap-3 rounded-xl border p-3",
                tier.reached ? "border-gold/50 bg-gold/10" : "border-border bg-surface"
              )}
            >
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", tier.reached ? "bg-gold text-on-gold" : "bg-surface-elevated text-text-muted")}>
                {tier.claimed ? <Check className="size-4" aria-hidden /> : tier.reached ? <Gift className="size-4" aria-hidden /> : <Lock className="size-4" aria-hidden />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{t.tier(tier.need)}</p>
                <p className="text-xs text-text-muted">
                  {t.tierReward(tier.fish)} + {styleText.names[tier.cosmetic] ?? tier.cosmetic}
                </p>
              </div>
              {tier.reached && <span className="text-xs text-gold">{tier.claimed ? t.claimed : t.reached}</span>}
            </li>
          ))}
        </ol>
        <p className="text-xs text-text-muted">{t.perFriend(data.rules.activeLevel, data.rules.fishLevel5, data.rules.starLevel, data.rules.fishLevel10)}</p>
      </section>

      <section aria-label={t.friends} className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t.friends}</h2>
        {data.friends.length === 0 ? (
          <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.none}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {data.friends.map((f) => (
              <li key={f.username} className="flex items-center justify-between rounded-xl border border-border bg-surface p-3 text-sm">
                <span className="font-semibold"><bdi>{f.username}</bdi></span>
                <span className={cn("text-xs", f.active ? "text-success" : "text-text-muted")}>
                  {t.level(f.level)} • {f.linked ? t.linked : f.active ? t.isActive : t.notYet(data.rules.activeLevel)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
