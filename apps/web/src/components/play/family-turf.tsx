"use client";

import * as React from "react";
import { Handshake, MapPinned } from "lucide-react";
import { toast } from "sonner";

import { ApiError, acceptPact, claimFamilyBlocks, endPact, getFamilyBlocks, proposePact, topFamilies } from "@/lib/api";
import type { FamilyBlocks, FamilySummary, MyFamily } from "@/lib/types";
import { districtName, familyText as t, timeLeft } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useShell } from "@/components/play/shell-data";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

/** Blocks of the district and pacts with other families. */
export function FamilyTurf({ mine, setMine }: { mine: MyFamily; setMine: (m: MyFamily) => void }) {
  const shell = useShell();
  const [blocks, setBlocks] = React.useState<FamilyBlocks | null>(null);
  const [others, setOthers] = React.useState<FamilySummary[] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [confirm, setConfirm] = React.useState<string | null>(null);
  const canPact = mine.perms?.includes("pacts") ?? false;
  const pacts = mine.pacts ?? [];

  const loadBlocks = React.useCallback(() => getFamilyBlocks().then(setBlocks, () => setBlocks(null)), []);
  React.useEffect(() => {
    void loadBlocks();
    if (canPact)
      topFamilies().then(
        (l) => setOthers(l.families),
        () => setOthers([])
      );
  }, [loadBlocks, canPact]);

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

  const claim = async () => {
    setBusy(true);
    try {
      const r = await claimFamilyBlocks();
      toast.success(t.gotFish(r.fish));
      shell.refresh();
      await loadBlocks();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const taken = new Set([mine.family?.id, ...pacts.map((p) => p.family.id)]);
  const candidates = (others ?? []).filter((f) => !taken.has(f.id)).slice(0, 10);

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="blocks-h" className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
        <h2 id="blocks-h" className="flex items-center gap-2 text-sm font-bold">
          <MapPinned className="size-4 text-gold" aria-hidden /> {t.blocksTitle}
        </h2>
        {blocks && <p className="text-xs text-text-muted">{t.blocksNote(blocks.fishPerBlock)}</p>}
        {!blocks ? (
          <div className="h-24 animate-pulse rounded-xl bg-background/40" />
        ) : (
          <>
            <ol className="grid grid-cols-3 gap-2">
              {blocks.blocks.map((b) => (
                <li
                  key={b.block}
                  className={cn(
                    "flex min-h-16 flex-col items-center justify-center rounded-xl border p-2 text-center text-[11px]",
                    b.mine ? "border-gold bg-gold/15" : b.family ? "border-border bg-background/40" : "border-dashed border-border text-text-muted"
                  )}
                >
                  <span className="font-semibold">{t.block(b.block)}</span>
                  <bdi className="truncate">{b.family ? `[${b.family.tag}]` : t.emptyBlock}</bdi>
                </li>
              ))}
            </ol>
            <p className="text-sm">{blocks.held > 0 ? t.held(blocks.held) : t.noneHeld}</p>
            {blocks.held > 0 &&
              (blocks.claimedToday ? (
                <p className="text-xs text-text-muted" role="status">
                  {t.claimed}
                </p>
              ) : (
                <Button variant="gold" className="min-h-11" disabled={busy} onClick={claim}>
                  {t.claim(blocks.held * blocks.fishPerBlock)}
                </Button>
              ))}
            {timeLeft(blocks.changesAt) && <p className="text-[11px] text-text-muted">{t.changes(timeLeft(blocks.changesAt)!)}</p>}
          </>
        )}
      </section>

      <section aria-labelledby="pacts-h" className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
        <h2 id="pacts-h" className="flex items-center gap-2 text-sm font-bold">
          <Handshake className="size-4 text-ice" aria-hidden /> {t.pactsTitle}
        </h2>
        <p className="text-xs text-text-muted">{t.pactsNote}</p>
        {pacts.length === 0 ? (
          <p className="text-sm text-text-muted">{t.noPacts}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {pacts.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 rounded-xl border border-border bg-background/40 p-3">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <bdi className="font-semibold">
                    {p.family.name} [{p.family.tag}]
                  </bdi>
                  <span className={cn("text-xs", p.status === "ACTIVE" ? "text-success" : "text-gold")}>
                    {p.status === "ACTIVE" ? t.pactActive : p.incoming ? t.pactWaitingUs : t.pactWaitingThem}
                  </span>
                </div>
                {canPact && (
                  <div className="flex flex-wrap gap-2">
                    {p.status === "PENDING" && p.incoming && (
                      <Button size="sm" variant="gold" className="min-h-11" disabled={busy} onClick={() => act(() => acceptPact(p.id))}>
                        {t.pactAccept}
                      </Button>
                    )}
                    {p.status === "ACTIVE" && confirm !== p.id ? (
                      <Button size="sm" variant="ghost" className="min-h-11 text-danger" onClick={() => setConfirm(p.id)}>
                        {t.pactEnd}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant={p.status === "ACTIVE" ? "danger" : "secondary"}
                        className="min-h-11"
                        disabled={busy}
                        onClick={() => act(() => endPact(p.id))}
                      >
                        {p.status === "ACTIVE" ? t.pactEndConfirm : p.incoming ? t.pactDecline : t.pactCancel}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {canPact ? (
          candidates.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="text-xs font-semibold">{t.pactFind}</p>
              <ul className="flex flex-col gap-1">
                {candidates.map((f) => (
                  <li key={f.id} className="flex min-h-11 items-center gap-2 rounded-xl border border-border px-3 text-sm">
                    <span className="min-w-0 flex-1 truncate">
                      <bdi>{f.name}</bdi>{" "}
                      <span className="text-text-muted">
                        [<bdi>{f.tag}</bdi>] • {districtName(f.districtName)}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="min-h-11 shrink-0"
                      disabled={busy}
                      onClick={() => act(() => proposePact(f.id), t.pactAsked)}
                    >
                      {t.pactAsk}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )
        ) : (
          <p className="text-[11px] text-text-muted">{t.pactOnlyOfficers}</p>
        )}
      </section>
    </div>
  );
}
