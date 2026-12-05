"use client";

import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DailyTask } from "@/components/game/daily-task";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import type { DailyTaskState } from "@/lib/types";

export function ToastDemo() {
  return (
    <Button
      variant="secondary"
      onClick={() =>
        toast.success("Deposit submitted", {
          description: "0x9f2c…a41b — verification pending.",
        })
      }
    >
      Trigger toast
    </Button>
  );
}

/** Interactive checkbox demo — the static rows in the lab are display-only. */
export function ControlledTaskDemo() {
  const [task, setTask] = React.useState<DailyTaskState>({
    key: "lab_toggle",
    title: "Interactive toggle demo",
    description: "This row is wired to local state.",
    reward: { xp: 10 },
    completed: false,
    progress: 0,
    target: 1,
  });

  return (
    <DailyTask
      task={task}
      onToggle={(_, completed) =>
        setTask((t) => ({ ...t, completed, progress: completed ? 1 : 0 }))
      }
    />
  );
}

/** Interactive empty/error states with working actions (client-side demo only). */
export function StateDemos() {
  return (
    <>
      <EmptyState
        title="Market shelf is bare"
        description="The catalog refreshes when the clock hits midnight."
        actionLabel="Scout catalog"
        onAction={() => toast("Catalog opens at midnight")}
      />
      <ErrorState
        message="The arena ledger didn't answer. Your coins are safe — retry in a moment."
        onRetry={() => toast.success("Reconnected to the ledger")}
      />
    </>
  );
}
