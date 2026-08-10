"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { searchUsers, type Paged } from "@/lib/mock/api";
import type { AdminUserSummary, UserStatus } from "@/lib/types";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { PermissionGate } from "@/components/permission-gate";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const columns: ColumnDef<AdminUserSummary, unknown>[] = [
  { accessorKey: "username", header: "Username", cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
  { accessorKey: "id", header: "ID", cell: ({ getValue }) => <span className="font-mono text-xs text-muted-foreground">{String(getValue())}</span> },
  { accessorKey: "status", header: "Status", cell: ({ getValue }) => <StatusBadge value={String(getValue())} /> },
  { accessorKey: "level", header: "Lvl", cell: ({ getValue }) => <span className="font-mono tabular-nums">{String(getValue())}</span> },
  { accessorKey: "rating", header: "Rating", cell: ({ getValue }) => <span className="font-mono tabular-nums">{String(getValue())}</span> },
  { accessorKey: "combatRating", header: "Combat", cell: ({ getValue }) => <span className="font-mono tabular-nums">{String(getValue())}</span> },
  {
    accessorKey: "cashCoins",
    header: "Cash",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toLocaleString()}</span>,
  },
  {
    accessorKey: "riskScore",
    header: "Risk",
    cell: ({ getValue }) => {
      const score = Number(getValue());
      return (
        <span className={`font-mono tabular-nums ${score > 60 ? "text-red-400" : score > 30 ? "text-amber-400" : ""}`}>
          {score}
        </span>
      );
    },
  },
  {
    accessorKey: "lastActiveAt",
    header: "Last active",
    cell: ({ getValue }) => (
      <span className="text-xs text-muted-foreground">{new Date(String(getValue())).toLocaleString()}</span>
    ),
  },
];

function PlayersSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<UserStatus | "ALL">("ALL");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Paged<AdminUserSummary> | null>(null);
  const [loading, setLoading] = useState(true);

  const run = useCallback(async () => {
    setLoading(true);
    const res = await searchUsers({ q, status, page, pageSize: 20 });
    setResult(res);
    setLoading(false);
  }, [q, status, page]);

  useEffect(() => {
    const t = setTimeout(run, 200); // debounce
    return () => clearTimeout(t);
  }, [run]);

  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <div>
      <PageHeader
        title="Players"
        description="Search by user ID, username, wallet address, or referral code."
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="ID, username, wallet, referral code…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v as UserStatus | "ALL");
            setPage(1);
          }}
        >
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {["ALL", "ACTIVE", "WAITLISTED", "INVITED", "SUSPENDED"].map((s) => (
              <SelectItem key={s} value={s}>
                {s === "ALL" ? "All statuses" : s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {result ? (
          <span className="text-sm text-muted-foreground">{result.total} result{result.total === 1 ? "" : "s"}</span>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={result?.items ?? []}
        emptyMessage={loading ? "Searching…" : "No players match."}
        onRowClick={(user) => router.push(`/players/${user.id}`)}
      />

      <div className="mt-4 flex items-center justify-between">
        <span className="text-sm text-muted-foreground">
          Page {page} of {totalPages}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function PlayersPage() {
  return (
    <PermissionGate permission="users.view">
      <PlayersSearch />
    </PermissionGate>
  );
}
