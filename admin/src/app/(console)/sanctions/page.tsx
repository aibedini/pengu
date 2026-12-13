"use client";

import { useState } from "react";
import { getSanctions } from "@/lib/game-api";
import { PageHeader } from "@/components/page-header";
import { PermissionGate } from "@/components/permission-gate";
import { SanctionTable } from "@/components/sanction-table";
import { ErrorBox, Explain, Loading, useAsync } from "@/components/async";
import { Button } from "@/components/ui/button";

function Sanctions() {
  const [activeOnly, setActiveOnly] = useState(true);
  const list = useAsync(() => getSanctions(activeOnly), [activeOnly]);
  return (
    <div>
      <PageHeader title="بن و سکوت" description="همه‌ی تنبیه‌های بازیکن‌ها؛ هم آن‌هایی که الان فعال‌اند و هم گذشته.">
        <Button data-tour="sanctions-filter" size="sm" variant="outline" onClick={() => setActiveOnly(!activeOnly)}>
          {activeOnly ? "نشان دادن همه، با گذشته" : "فقط فعال‌ها"}
        </Button>
      </PageHeader>
      <Explain>
        <b>سکوت</b> یعنی بازیکن نمی‌تواند پیام بفرستد ولی بازی می‌کند. <b>بن</b> یعنی کلاً نمی‌تواند وارد شود و در مبارزه‌ی شب هم نیست.
        تنبیه تازه را از پرونده‌ی بازیکن یا از کنار پیامش در صفحه‌ی «چت‌ها» بدهید.
      </Explain>
      {list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : null}
      {!list.data ? <Loading /> : <SanctionTable items={list.data} onChanged={list.reload} />}
    </div>
  );
}

export default function SanctionsPage() {
  return (
    <PermissionGate permission="sanctions.view">
      <Sanctions />
    </PermissionGate>
  );
}
