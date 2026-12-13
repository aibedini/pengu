"use client";

import { getUserSanctions } from "@/lib/game-api";
import { useSession } from "@/lib/session";
import { SanctionDialog } from "@/components/sanction-dialog";
import { SanctionTable } from "@/components/sanction-table";
import { ErrorBox, Loading, useAsync } from "@/components/async";
import { Button } from "@/components/ui/button";

export function SanctionsTab({ userId, username }: { userId: string; username: string }) {
  const { can } = useSession();
  const list = useAsync(() => getUserSanctions(userId), [userId]);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">همه‌ی بن‌ها و سکوت‌های این بازیکن، از اول تا حالا.</p>
        {can("sanctions.mute") ? (
          <SanctionDialog userId={userId} username={username} trigger={<Button size="sm" variant="destructive">تنبیه تازه</Button>} onDone={list.reload} />
        ) : null}
      </div>
      {list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : null}
      {!list.data ? <Loading rows={1} /> : <SanctionTable items={list.data} onChanged={list.reload} showPlayer={false} />}
    </div>
  );
}
