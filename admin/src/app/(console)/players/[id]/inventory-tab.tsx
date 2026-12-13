"use client";

import { useEffect, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { getUserInventory } from "@/lib/mock/api-ext";
import type { InventoryItem } from "@/lib/types-ext";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";

const columns: ColumnDef<InventoryItem, unknown>[] = [
  {
    accessorKey: "name",
    header: "آیتم",
    cell: ({ row }) => (
      <div>
        <div className="font-medium">{row.original.name}</div>
        <div className="font-mono text-xs text-muted-foreground">{row.original.itemCode}</div>
      </div>
    ),
  },
  {
    accessorKey: "rarity",
    header: "کمیابی",
    cell: ({ getValue }) => <StatusBadge value={String(getValue())} />,
  },
  {
    accessorKey: "slot",
    header: "جا",
    cell: ({ getValue }) => <span className="font-mono text-xs uppercase">{String(getValue())}</span>,
  },
  {
    accessorKey: "acquiredAt",
    header: "گرفته شده",
    cell: ({ getValue }) => (
      <span className="text-xs text-muted-foreground">
        {new Date(String(getValue())).toLocaleString("fa-IR")}
      </span>
    ),
  },
  {
    accessorKey: "purchaseSource",
    header: "از کجا",
    cell: ({ getValue }) => <StatusBadge value={String(getValue())} />,
  },
  {
    accessorKey: "currency",
    header: "واحد پول",
    cell: ({ getValue }) => (
      <span className="font-mono text-xs">{getValue() ? String(getValue()) : "—"}</span>
    ),
  },
  {
    accessorKey: "pricePaid",
    header: "قیمت پرداختی",
    cell: ({ getValue }) => (
      <span className="font-mono tabular-nums">
        {getValue() === null ? "—" : Number(getValue()).toLocaleString("fa-IR")}
      </span>
    ),
  },
  {
    accessorKey: "equipped",
    header: "پوشیده",
    cell: ({ getValue }) =>
      getValue() ? <StatusBadge value="EQUIPPED" /> : <span className="text-xs text-muted-foreground">—</span>,
  },
];

export function InventoryTab({ userId }: { userId: string }) {
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getUserInventory(userId)
      .then(setItems)
      .catch((e) => setError(e instanceof Error ? e.message : "کوله‌پشتی بار نشد"));
  }, [userId]);

  if (error) {
    return <div className="rounded-md border p-6 text-sm text-red-400">{error}</div>;
  }

  if (!items) {
    return <Skeleton className="h-64" />;
  }

  return (
    <div>
      <p className="mb-3 text-xs text-muted-foreground">
        مدیر نمی‌تواند تجهیزات پولی را مستقیم بدهد؛ از «دادن آیتم» استفاده کنید.
      </p>
      <DataTable columns={columns} data={items} emptyMessage="کوله‌پشتی خالی است." />
    </div>
  );
}
