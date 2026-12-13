"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { getFamilies, type FamilyRow } from "@/lib/game-api";
import { dateOnly, districtName, num } from "@/lib/fa";
import { PageHeader } from "@/components/page-header";
import { PermissionGate } from "@/components/permission-gate";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { ErrorBox, Explain, Loading, useAsync } from "@/components/async";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

const columns: ColumnDef<FamilyRow, unknown>[] = [
  {
    header: "باند",
    cell: ({ row }) => (
      <div>
        <span className="font-medium">{row.original.name}</span> <Badge variant="outline" className="ms-1 text-[10px]">{row.original.tag}</Badge>
        {row.original.motto ? <div className="text-xs text-muted-foreground">«{row.original.motto}»</div> : null}
      </div>
    ),
  },
  { header: "محله", cell: ({ row }) => districtName(row.original.district) },
  { header: "اعضا", cell: ({ row }) => num(row.original.members) },
  { header: "رئیس", cell: ({ row }) => row.original.boss ?? <span className="text-red-400">بی‌رئیس</span> },
  { header: "عضوگیری", cell: ({ row }) => (row.original.open ? "باز" : "بسته") },
  { header: "سرقت", cell: ({ row }) => (row.original.heist ? <StatusBadge value={row.original.heist} /> : "—") },
  { header: "ساخته شده", cell: ({ row }) => <span className="text-xs text-muted-foreground">{dateOnly(row.original.createdAt)}</span> },
];

function Families() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const list = useAsync(() => getFamilies(query), [query]);
  return (
    <div>
      <PageHeader title="باندها" description="هر باند چند پنگوئن است که با هم در یک محله کار می‌کنند، سرقت می‌زنند و به هم کمک می‌کنند." />
      <Explain>روی هر باند بزنید تا اعضا، سرقت‌ها و چتش را ببینید و اگر لازم بود اسمش را درست کنید یا رئیسش را عوض کنید.</Explain>
      <form
        data-tour="families-search"
        className="mb-4 flex max-w-md items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q.trim());
        }}
      >
        <div className="relative flex-1">
          <Search className="absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="اسم یا نشان باند…" className="ps-8" />
        </div>
      </form>
      {list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : null}
      {!list.data ? (
        <Loading />
      ) : (
        <DataTable columns={columns} data={list.data} emptyMessage="هیچ باندی پیدا نشد." onRowClick={(f) => router.push(`/game/families/${f.id}`)} />
      )}
    </div>
  );
}

export default function FamiliesPage() {
  return (
    <PermissionGate permission="game.view">
      <Families />
    </PermissionGate>
  );
}
