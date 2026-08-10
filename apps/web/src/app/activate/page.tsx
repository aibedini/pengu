"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Clock, FlaskConical, Link2, Send } from "lucide-react";
import { toast } from "sonner";

import { activate, ApiError, getMe, getPosition } from "@/lib/api";
import type { ActivationResult, MeResponse } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CashCoin } from "@/components/game/cash-coin";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { VoucherCoin } from "@/components/game/voucher-coin";

const TX_HASH_RE = /^0x[a-fA-F0-9]{64}$/;

/**
 * Activation: INVITED users turn a (test-mode) deposit into their starter package.
 * 10 USDT on BSC → 1000 Cash Coins + 500 Voucher Coins.
 */
export default function ActivatePage() {
  const router = useRouter();
  const [me, setMe] = React.useState<MeResponse | null>(null);
  const [waitlistPosition, setWaitlistPosition] = React.useState<number | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [txHash, setTxHash] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<ActivationResult | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const meRes = await getMe();
      setMe(meRes);
      if (meRes.admissionStatus === "WAITLISTED") {
        try {
          const pos = await getPosition();
          setWaitlistPosition(pos.waitlistPosition);
        } catch {
          // position unavailable — EmptyState still renders
        }
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, "NETWORK", "Could not reach the arena.")
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(frame);
  }, [load]);

  React.useEffect(() => {
    if (error?.status === 401) router.replace("/dev-login");
    if (me?.admissionStatus === "ACTIVE") router.replace("/home");
  }, [error, me, router]);

  async function onActivate(e: React.FormEvent) {
    e.preventDefault();
    if (!TX_HASH_RE.test(txHash)) {
      toast.error("Invalid tx hash — expected 0x followed by 64 hex characters");
      return;
    }
    setBusy(true);
    try {
      const res = await activate(txHash);
      setResult(res);
      toast.success("Account activated");
    } catch (err) {
      if (err instanceof ApiError) {
        toast.error(`${err.code}: ${err.message}`);
      } else {
        toast.error("Activation failed — try again");
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={3} />
      </main>
    );
  }

  if (error && error.status !== 401) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={load} />
      </main>
    );
  }

  if (!me || me.admissionStatus === "ACTIVE") {
    // redirect in flight
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={2} />
      </main>
    );
  }

  if (me.admissionStatus === "WAITLISTED") {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <EmptyState
          icon={Clock}
          title="Wait for your invite"
          description={
            waitlistPosition !== null
              ? `You're #${waitlistPosition} in the queue. Invites go out as capacity opens.`
              : "Invites go out as capacity opens. Check back soon."
          }
        />
        <Button asChild variant="secondary" className="mt-4">
          <Link href="/">Back to the surface</Link>
        </Button>
      </main>
    );
  }

  if (me.admissionStatus === "SUSPENDED") {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <EmptyState
          title="Account suspended"
          description="This account can't activate. Contact the house."
        />
      </main>
    );
  }

  // INVITED — success screen after activation
  if (result) {
    return (
      <main className="flex flex-1 flex-col justify-center gap-6 px-4 py-6">
        <Card className="flex flex-col items-center gap-4 p-6 text-center">
          <span className="flex size-14 items-center justify-center rounded-full border border-success/40 bg-success/10 text-success">
            <Check className="size-6" strokeWidth={2} />
          </span>
          <h1 className="font-display text-2xl font-bold tracking-tighter">
            You&apos;re in.
          </h1>
          <p className="text-sm text-text-muted">
            Your starter package has been credited.
          </p>
          <div className="flex items-center gap-6">
            <CashCoin amount={result.credited.cashCoins} size="lg" />
            <VoucherCoin amount={result.credited.voucherCoins} size="lg" />
          </div>
        </Card>
        <Button asChild size="lg">
          <Link href="/home">
            Enter the arena <ArrowRight />
          </Link>
        </Button>
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 py-6">
      <header className="flex flex-col gap-2">
        <Badge variant="gold" className="w-fit">
          <FlaskConical />
          TEST MODE — no real funds
        </Badge>
        <h1 className="font-display text-2xl font-bold tracking-tighter">ACTIVATION</h1>
        <p className="text-sm leading-relaxed text-text-muted">
          Deposit <span className="font-semibold text-text-primary">10 USDT</span> on
          BNB Smart Chain and your invite turns into{" "}
          <CashCoin amount={1000} size="sm" /> +{" "}
          <VoucherCoin amount={500} size="sm" />.
        </p>
      </header>

      {/* Step 1 — link wallet (placeholder in test phase) */}
      <Card className="flex items-center gap-3 p-4 opacity-60">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text-muted">
          <Link2 className="size-4" strokeWidth={1.5} />
        </span>
        <div className="flex-1">
          <p className="font-display text-sm font-semibold tracking-tight">
            1. Link your BSC wallet
          </p>
          <p className="text-xs text-text-muted">Coming soon in the test phase.</p>
        </div>
        <Badge variant="outline">Soon</Badge>
      </Card>

      {/* Step 2 — submit deposit tx hash */}
      <Card className="flex flex-col gap-4 p-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-ice/30 bg-ice/10 text-ice">
            <Send className="size-4" strokeWidth={1.5} />
          </span>
          <div>
            <p className="font-display text-sm font-semibold tracking-tight">
              2. Submit your deposit
            </p>
            <p className="text-xs text-text-muted">
              Paste the transaction hash — the house verifies it on-chain.
            </p>
          </div>
        </div>
        <form onSubmit={onActivate} className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <label htmlFor="tx-hash" className="text-sm font-medium">
              Deposit transaction hash
            </label>
            <Input
              id="tx-hash"
              placeholder="0x…"
              value={txHash}
              onChange={(e) => setTxHash(e.target.value.trim())}
              className="font-mono"
              spellCheck={false}
              required
            />
            <p className="text-xs text-text-muted">
              0x followed by 64 hexadecimal characters.
            </p>
          </div>
          <Button type="submit" size="lg" disabled={busy || !TX_HASH_RE.test(txHash)}>
            {busy ? "Verifying…" : "Activate"}
          </Button>
        </form>
      </Card>
    </main>
  );
}
