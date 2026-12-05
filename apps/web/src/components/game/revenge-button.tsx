"use client";

import * as React from "react";
import { Flame } from "lucide-react";

import { ApiError, askRevenge } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/** Shown under a night fight you lost: ask the winner for a rematch. */
export function RevengeButton({ fightId }: { fightId: string }) {
  const [state, setState] = React.useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = React.useState<string | null>(null);

  async function ask() {
    setState("busy");
    setError(null);
    try {
      await askRevenge(fightId);
      setState("sent");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "اینترنتت قطع شد. دوباره امتحان کن.");
      setState("idle");
    }
  }

  return (
    <Card className="flex flex-col gap-3 border-combat/30 p-4">
      <p className="text-sm leading-relaxed text-text-muted">
        {state === "sent"
          ? "درخواستت رفت. اگه قبول کنه، یکی از شب‌های بعد دوباره روبه‌روی هم می‌ایستین."
          : "دلت پیش این دعوا مونده؟ از حریفت بخواه یه شب دیگه دوباره باهات دعوا کنه. اگه قبول کنه، شب بعد اول شما دو تا رو با هم جفت می‌کنیم."}
      </p>
      {error && <p className="text-sm text-danger">{error}</p>}
      {state !== "sent" && (
        <Button variant="combat" onClick={ask} disabled={state === "busy"}>
          <Flame /> حساب‌کشی می‌خوام
        </Button>
      )}
    </Card>
  );
}
