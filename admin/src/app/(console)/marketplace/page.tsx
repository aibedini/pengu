"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { getCatalog, getRotations, publishRotation, saveCatalogItem } from "@/lib/mock/api-ext";
import type { CatalogItem, MarketRotation } from "@/lib/types-ext";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { ReasonDialog } from "@/components/reason-dialog";
import { PermissionGate } from "@/components/permission-gate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const RARITIES = ["COMMON", "RARE", "EPIC", "LEGENDARY"] as const;
const SLOTS = ["head", "body", "gadget"] as const;
const STATES = ["DRAFT", "REVIEW", "SCHEDULED", "ACTIVE", "ARCHIVED"] as const;
const CURRENCIES = ["CASH", "VOUCHER"] as const;
const STAT_KEYS = ["power", "guard", "speed", "tactics"] as const;
const STAT_SHORT: Record<(typeof STAT_KEYS)[number], string> = { power: "P", guard: "G", speed: "S", tactics: "T" };

function modifiersSummary(m: CatalogItem["modifiers"]): string {
  const parts = STAT_KEYS.filter((k) => m[k] !== 0).map((k) => `${m[k] > 0 ? "+" : ""}${m[k]} ${STAT_SHORT[k]}`);
  return parts.length ? parts.join(" / ") : "—";
}

const itemSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]+_V\d+$/, "Versioned code required, e.g. IRON_VEST_V2"),
  name: z.string().trim().min(2, "Name is required"),
  description: z.string().trim().min(10, "Description is required (min 10 characters)"),
  rarity: z.enum(RARITIES),
  slot: z.enum(SLOTS),
  modifiers: z.object({
    power: z.number().int(),
    guard: z.number().int(),
    speed: z.number().int(),
    tactics: z.number().int(),
  }),
  specialEffect: z.string().trim(),
  price: z.number().int().min(0, "Price must be ≥ 0"),
  allowedCurrency: z.enum(CURRENCIES),
  enabled: z.boolean(),
  season: z.string().trim().min(1, "Season is required, e.g. S2"),
  state: z.enum(STATES),
  purchaseCount: z.number().int().min(0),
  revenue: z.number().int().min(0),
});

type ItemFormValues = z.infer<typeof itemSchema>;

const NEW_ITEM: ItemFormValues = {
  code: "",
  name: "",
  description: "",
  rarity: "COMMON",
  slot: "head",
  modifiers: { power: 0, guard: 0, speed: 0, tactics: 0 },
  specialEffect: "",
  price: 0,
  allowedCurrency: "VOUCHER",
  enabled: false,
  season: "S2",
  state: "DRAFT",
  purchaseCount: 0,
  revenue: 0,
};

function toFormValues(item: CatalogItem): ItemFormValues {
  return { ...item, modifiers: { ...item.modifiers }, specialEffect: item.specialEffect ?? "" };
}

function EnumSelect<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: readonly T[];
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Select value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function ItemEditorDialog({
  item,
  open,
  onOpenChange,
  onSaved,
}: {
  item: CatalogItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { session } = useSession();
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState<CatalogItem | null>(null);
  const reasonTriggerRef = useRef<HTMLButtonElement>(null);

  // ReasonDialog manages its own open state — auto-click its hidden trigger
  // once a validated item is pending, so the audited-reason step opens.
  useEffect(() => {
    if (pending) reasonTriggerRef.current?.click();
  }, [pending]);
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ItemFormValues>({ resolver: zodResolver(itemSchema), defaultValues: NEW_ITEM });

  useEffect(() => {
    if (open) {
      reset(item ? toFormValues(item) : NEW_ITEM);
      setServerError(null);
    }
  }, [open, item, reset]);

  const editingActive = item?.state === "ACTIVE";

  const submit = handleSubmit((values) => {
    setServerError(null);
    setPending({ ...values, specialEffect: values.specialEffect || null });
  });

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{item ? `Edit ${item.code}` : "New item version"}</DialogTitle>
            <DialogDescription>
              {editingActive
                ? "This item is ACTIVE and referenced by historical fights — balance changes will be rejected (409). Only the enabled flag may change; publish a new version instead."
                : "Creates or updates a catalog item. Saving requires an audited reason."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="code">Code</Label>
                <Input id="code" className="font-mono" placeholder="IRON_VEST_V2" disabled={!!item} {...register("code")} />
                {errors.code ? <p className="text-xs text-red-400">{errors.code.message}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" placeholder="Iron Vest Mk II" {...register("name")} />
                {errors.name ? <p className="text-xs text-red-400">{errors.name.message}</p> : null}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" {...register("description")} />
              {errors.description ? <p className="text-xs text-red-400">{errors.description.message}</p> : null}
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Controller control={control} name="rarity" render={({ field }) => (
                <EnumSelect label="Rarity" value={field.value} onChange={field.onChange} options={RARITIES} />
              )} />
              <Controller control={control} name="slot" render={({ field }) => (
                <EnumSelect label="Slot" value={field.value} onChange={field.onChange} options={SLOTS} />
              )} />
              <Controller control={control} name="state" render={({ field }) => (
                <EnumSelect label="State" value={field.value} onChange={field.onChange} options={STATES} />
              )} />
              <Controller control={control} name="allowedCurrency" render={({ field }) => (
                <EnumSelect label="Currency" value={field.value} onChange={field.onChange} options={CURRENCIES} />
              )} />
            </div>
            <div>
              <Label>Modifiers</Label>
              <div className="mt-2 grid grid-cols-4 gap-3">
                {STAT_KEYS.map((k) => (
                  <div key={k} className="space-y-1">
                    <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{k}</div>
                    <Input type="number" className="font-mono" {...register(`modifiers.${k}`, { valueAsNumber: true })} />
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="space-y-2">
                <Label htmlFor="price">Price</Label>
                <Input id="price" type="number" className="font-mono" {...register("price", { valueAsNumber: true })} />
                {errors.price ? <p className="text-xs text-red-400">{errors.price.message}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="season">Season</Label>
                <Input id="season" className="font-mono" placeholder="S2" {...register("season")} />
                {errors.season ? <p className="text-xs text-red-400">{errors.season.message}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="specialEffect">Special effect</Label>
                <Input id="specialEffect" className="font-mono" placeholder="SHIELD_14 (optional)" {...register("specialEffect")} />
              </div>
              <Controller control={control} name="enabled" render={({ field }) => (
                <EnumSelect
                  label="Enabled"
                  value={field.value ? "ENABLED" : "DISABLED"}
                  onChange={(v) => field.onChange(v === "ENABLED")}
                  options={["ENABLED", "DISABLED"]}
                />
              )} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="purchaseCount">Purchase count</Label>
                <Input id="purchaseCount" type="number" className="font-mono" {...register("purchaseCount", { valueAsNumber: true })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="revenue">Revenue</Label>
                <Input id="revenue" type="number" className="font-mono" {...register("revenue", { valueAsNumber: true })} />
              </div>
            </div>
            {serverError ? (
              <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">{serverError}</p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                Continue
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {pending && session ? (
        <ReasonDialog
          trigger={
            <span>
              <button ref={reasonTriggerRef} type="button" className="hidden" aria-hidden />
            </span>
          }
          title={`Save ${pending.code}`}
          description="This writes to the item catalog and is recorded in the immutable audit log."
          confirmLabel="Save item"
          onConfirm={async (payload) => {
            try {
              await saveCatalogItem(pending, { adminId: session.adminId, displayName: session.displayName }, payload);
            } catch (err) {
              // Surface backend errors (e.g. 409 versioning) in the editor dialog.
              setServerError(err instanceof Error ? err.message : "Save failed");
              setPending(null);
              return;
            }
            setPending(null);
            onOpenChange(false);
            toast.success(`${pending.code} saved`);
            onSaved();
          }}
        />
      ) : null}
    </>
  );
}

const columns: ColumnDef<CatalogItem, unknown>[] = [
  { accessorKey: "code", header: "Code", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  { accessorKey: "name", header: "Name", cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
  { accessorKey: "rarity", header: "Rarity", cell: ({ getValue }) => <StatusBadge value={String(getValue())} /> },
  { accessorKey: "slot", header: "Slot", cell: ({ getValue }) => <span className="font-mono text-xs text-muted-foreground">{String(getValue())}</span> },
  {
    accessorKey: "modifiers",
    header: "Modifiers",
    cell: ({ getValue }) => (
      <span className="font-mono text-xs tabular-nums">{modifiersSummary(getValue() as CatalogItem["modifiers"])}</span>
    ),
  },
  {
    id: "price",
    header: "Price",
    cell: ({ row }) => (
      <span className="font-mono tabular-nums">
        {row.original.price.toLocaleString()} <span className="text-xs text-muted-foreground">{row.original.allowedCurrency}</span>
      </span>
    ),
  },
  {
    accessorKey: "enabled",
    header: "Enabled",
    cell: ({ getValue }) => <StatusBadge value={getValue() ? "ENABLED" : "DISABLED"} />,
  },
  { accessorKey: "season", header: "Season", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  { accessorKey: "state", header: "State", cell: ({ getValue }) => <StatusBadge value={String(getValue())} /> },
  {
    accessorKey: "purchaseCount",
    header: "Purchases",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toLocaleString()}</span>,
  },
  {
    accessorKey: "revenue",
    header: "Revenue",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toLocaleString()}</span>,
  },
];

function RotationCard({ rotation, onChanged }: { rotation: MarketRotation; onChanged: () => void }) {
  const { session, can } = useSession();
  const publishable = rotation.state === "DRAFT" || rotation.state === "REVIEW";

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-sm">{rotation.name}</CardTitle>
          <StatusBadge value={rotation.state} />
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-xs">
        <div className="flex flex-wrap gap-1.5">
          {rotation.itemCodes.map((code) => (
            <span key={code} className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              {code}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 text-muted-foreground">
          <div>
            Starts <span className="text-foreground">{new Date(rotation.startsAt).toLocaleString()}</span>
          </div>
          <div>
            Created by <span className="font-mono text-foreground">{rotation.createdBy}</span>
          </div>
          <div>
            Reviewed by <span className="font-mono text-foreground">{rotation.reviewedBy ?? "—"}</span>
          </div>
          <div>
            Published{" "}
            <span className="text-foreground">{rotation.publishedAt ? new Date(rotation.publishedAt).toLocaleString() : "—"}</span>
          </div>
        </div>
        {publishable && can("marketplace.manage") && session ? (
          <ReasonDialog
            trigger={<Button size="sm" variant="outline">Publish</Button>}
            title={`Publish ${rotation.name}`}
            description="Schedules the rotation for its start time. Settled purchases are immutable — the rotation can no longer be edited after activation."
            confirmLabel="Publish rotation"
            onConfirm={async (payload) => {
              await publishRotation(rotation.id, { adminId: session.adminId, displayName: session.displayName }, payload);
              toast.success(`${rotation.name} published`);
              onChanged();
            }}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}

function Marketplace() {
  const { can } = useSession();
  const [catalog, setCatalog] = useState<CatalogItem[] | null>(null);
  const [rotations, setRotations] = useState<MarketRotation[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogItem | null>(null);

  const load = useCallback(async () => {
    const [items, rots] = await Promise.all([getCatalog(), getRotations()]);
    setCatalog([...items]);
    setRotations([...rots]);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title="Marketplace & Content"
        description="Item catalog with versioned balance changes, and marketplace rotations with a draft → review → publish workflow."
      >
        {can("marketplace.manage") && (
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setEditorOpen(true);
            }}
          >
            New item version
          </Button>
        )}
      </PageHeader>

      <Alert className="mb-4 border-amber-500/40 bg-amber-500/5">
        <AlertTitle>Versioning rule</AlertTitle>
        <AlertDescription>
          Items used in historical fights are immutable — publish IRON_VEST_V2, never edit V1. The backend rejects balance
          changes to ACTIVE items with a 409; only the enabled flag may be toggled in place.
        </AlertDescription>
      </Alert>

      <DataTable
        columns={columns}
        data={catalog ?? []}
        emptyMessage={catalog ? "No catalog items." : "Loading catalog…"}
        onRowClick={
          can("marketplace.manage")
            ? (item) => {
                setEditing(item);
                setEditorOpen(true);
              }
            : undefined
        }
      />

      <h2 className="mb-3 mt-8 text-sm font-semibold tracking-tight">Rotations</h2>
      <div className="grid gap-4 lg:grid-cols-3">
        {rotations.map((rot) => (
          <RotationCard key={rot.id} rotation={rot} onChanged={load} />
        ))}
        {!rotations.length && <p className="text-sm text-muted-foreground">Loading rotations…</p>}
      </div>

      <ItemEditorDialog item={editing} open={editorOpen} onOpenChange={setEditorOpen} onSaved={load} />
    </div>
  );
}

export default function MarketplacePage() {
  return (
    <PermissionGate permission="marketplace.view">
      <Marketplace />
    </PermissionGate>
  );
}
