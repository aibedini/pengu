"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { getMissionMetrics, getMissions, saveMission } from "@/lib/mock/api-ext";
import type { Mission, MissionMetrics } from "@/lib/types-ext";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { StatCard } from "@/components/stat-card";
import { ReasonDialog } from "@/components/reason-dialog";
import { PermissionGate } from "@/components/permission-gate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

const TRIGGERS = [
  "LOGIN",
  "VIEW_INTEL",
  "VIEW_REPLAY",
  "SET_LOADOUT",
  "VISIT_MARKET",
  "TRAINING",
  "WIN_FIGHT",
  "FIGHT_STREAK",
] as const;
const REWARD_TYPES = ["XP", "VOUCHER", "PREP_POINTS", "COSMETIC_PROGRESS"] as const;

const missionSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]+$/, "Uppercase snake-case code required, e.g. DAILY_LOGIN"),
  title: z.string().trim().min(2, "Title is required"),
  description: z.string().trim().min(10, "Description is required (min 10 characters)"),
  trigger: z.enum(TRIGGERS),
  target: z.number().int().min(1, "Target must be ≥ 1"),
  rewardType: z.enum(REWARD_TYPES),
  rewardAmount: z.number().int().min(1, "Reward amount must be ≥ 1"),
  startsAt: z.string().min(1, "Start is required"),
  endsAt: z.string().min(1, "End is required"),
  maxCompletionsPerUser: z.number().int().min(1, "Must be ≥ 1"),
  enabled: z.boolean(),
});

type MissionFormValues = z.infer<typeof missionSchema>;

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function newMissionDefaults(): MissionFormValues {
  const now = new Date();
  const end = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
  return {
    code: "",
    title: "",
    description: "",
    trigger: "LOGIN",
    target: 1,
    rewardType: "XP",
    rewardAmount: 50,
    startsAt: toLocalInput(now.toISOString()),
    endsAt: toLocalInput(end.toISOString()),
    maxCompletionsPerUser: 1,
    enabled: false,
  };
}

function toFormValues(m: Mission): MissionFormValues {
  return { ...m, startsAt: toLocalInput(m.startsAt), endsAt: toLocalInput(m.endsAt) };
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
              {o.replace(/_/g, " ")}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function MissionEditorDialog({
  mission,
  open,
  onOpenChange,
  onSaved,
}: {
  mission: Mission | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { session } = useSession();
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState<Mission | null>(null);
  const reasonTriggerRef = useRef<HTMLButtonElement>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<MissionFormValues>({ resolver: zodResolver(missionSchema), defaultValues: newMissionDefaults() });

  useEffect(() => {
    if (open) {
      reset(mission ? toFormValues(mission) : newMissionDefaults());
      setServerError(null);
    }
  }, [open, mission, reset]);

  // ReasonDialog manages its own open state — auto-click its hidden trigger
  // once a validated mission is pending, so the audited-reason step opens.
  useEffect(() => {
    if (pending) reasonTriggerRef.current?.click();
  }, [pending]);

  const rewardType = watch("rewardType");

  const submit = handleSubmit((values) => {
    setServerError(null);
    setPending({
      ...values,
      startsAt: new Date(values.startsAt).toISOString(),
      endsAt: new Date(values.endsAt).toISOString(),
    });
  });

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{mission ? `Edit ${mission.code}` : "New mission"}</DialogTitle>
            <DialogDescription>
              Prep-point rewards are capped by MAX_DAILY_PREP — the backend rejects out-of-range values. Saving requires an
              audited reason.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="code">Code</Label>
                <Input id="code" className="font-mono" placeholder="DAILY_LOGIN" disabled={!!mission} {...register("code")} />
                {errors.code ? <p className="text-xs text-red-400">{errors.code.message}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="title">Title</Label>
                <Input id="title" placeholder="Daily Login" {...register("title")} />
                {errors.title ? <p className="text-xs text-red-400">{errors.title.message}</p> : null}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" {...register("description")} />
              {errors.description ? <p className="text-xs text-red-400">{errors.description.message}</p> : null}
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Controller control={control} name="trigger" render={({ field }) => (
                <EnumSelect label="Trigger" value={field.value} onChange={field.onChange} options={TRIGGERS} />
              )} />
              <div className="space-y-2">
                <Label htmlFor="target">Target</Label>
                <Input id="target" type="number" className="font-mono" {...register("target", { valueAsNumber: true })} />
                {errors.target ? <p className="text-xs text-red-400">{errors.target.message}</p> : null}
              </div>
              <Controller control={control} name="rewardType" render={({ field }) => (
                <EnumSelect label="Reward type" value={field.value} onChange={field.onChange} options={REWARD_TYPES} />
              )} />
              <div className="space-y-2">
                <Label htmlFor="rewardAmount">
                  Reward amount
                  {rewardType === "PREP_POINTS" ? (
                    <span className="ml-1 text-[10px] uppercase tracking-wider text-amber-400">capped</span>
                  ) : null}
                </Label>
                <Input id="rewardAmount" type="number" className="font-mono" {...register("rewardAmount", { valueAsNumber: true })} />
                {errors.rewardAmount ? <p className="text-xs text-red-400">{errors.rewardAmount.message}</p> : null}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="space-y-2">
                <Label htmlFor="startsAt">Starts</Label>
                <Input id="startsAt" type="datetime-local" className="font-mono text-xs" {...register("startsAt")} />
                {errors.startsAt ? <p className="text-xs text-red-400">{errors.startsAt.message}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="endsAt">Ends</Label>
                <Input id="endsAt" type="datetime-local" className="font-mono text-xs" {...register("endsAt")} />
                {errors.endsAt ? <p className="text-xs text-red-400">{errors.endsAt.message}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="maxCompletionsPerUser">Max / user</Label>
                <Input
                  id="maxCompletionsPerUser"
                  type="number"
                  className="font-mono"
                  {...register("maxCompletionsPerUser", { valueAsNumber: true })}
                />
                {errors.maxCompletionsPerUser ? (
                  <p className="text-xs text-red-400">{errors.maxCompletionsPerUser.message}</p>
                ) : null}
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
            {serverError ? (
              <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">{serverError}</p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit">Continue</Button>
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
          description="This creates or updates a mission and is recorded in the immutable audit log."
          confirmLabel="Save mission"
          onConfirm={async (payload) => {
            try {
              await saveMission(pending, { adminId: session.adminId, displayName: session.displayName }, payload);
            } catch (err) {
              // Surface backend safe-range errors (e.g. PREP_POINTS > cap) in the editor dialog.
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

function PrepDistribution({ metrics }: { metrics: MissionMetrics }) {
  const max = Math.max(...metrics.prepDistribution.map((b) => b.users), 1);
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="text-sm">Daily prep-point distribution</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex h-36 items-end gap-3">
          {metrics.prepDistribution.map((b) => (
            <div key={b.points} className="flex flex-1 flex-col items-center gap-1">
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">{b.users}</span>
              <div
                className="w-full rounded-t bg-sky-500/30 ring-1 ring-sky-500/40"
                style={{ height: `${Math.max(4, (b.users / max) * 100)}%` }}
                title={`${b.users} users at ${b.points} prep points`}
              />
              <span className="font-mono text-[10px] tabular-nums">{b.points}p</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function missionColumns(onEdit: (m: Mission) => void, canManage: boolean): ColumnDef<Mission, unknown>[] {
  const cols: ColumnDef<Mission, unknown>[] = [
    { accessorKey: "code", header: "Code", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    { accessorKey: "title", header: "Title", cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
    { accessorKey: "trigger", header: "Trigger", cell: ({ getValue }) => <StatusBadge value={String(getValue())} /> },
    { accessorKey: "target", header: "Target", cell: ({ getValue }) => <span className="font-mono tabular-nums">{String(getValue())}</span> },
    {
      id: "reward",
      header: "Reward",
      cell: ({ row }) => (
        <span className="font-mono tabular-nums">
          {row.original.rewardAmount.toLocaleString()}{" "}
          <span className="text-xs text-muted-foreground">{row.original.rewardType.replace(/_/g, " ")}</span>
        </span>
      ),
    },
    {
      id: "window",
      header: "Window",
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {new Date(row.original.startsAt).toLocaleDateString()} – {new Date(row.original.endsAt).toLocaleDateString()}
        </span>
      ),
    },
    {
      accessorKey: "maxCompletionsPerUser",
      header: "Max/user",
      cell: ({ getValue }) => <span className="font-mono tabular-nums">{String(getValue())}</span>,
    },
    {
      accessorKey: "enabled",
      header: "Enabled",
      cell: ({ getValue }) => <StatusBadge value={getValue() ? "ENABLED" : "DISABLED"} />,
    },
  ];
  if (canManage) {
    cols.push({
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <Button size="sm" variant="ghost" onClick={() => onEdit(row.original)}>
          Edit
        </Button>
      ),
    });
  }
  return cols;
}

function Tasks() {
  const { can } = useSession();
  const [missions, setMissions] = useState<Mission[] | null>(null);
  const [metrics, setMetrics] = useState<MissionMetrics | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Mission | null>(null);

  const canManage = can("tasks.manage");

  const load = useCallback(async () => {
    const [m, mx] = await Promise.all([getMissions(), getMissionMetrics()]);
    setMissions([...m]);
    setMetrics(mx);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openEditor = (m: Mission | null) => {
    setEditing(m);
    setEditorOpen(true);
  };

  return (
    <div>
      <PageHeader
        title="Daily Tasks & Missions"
        description="Mission manager with prep-point safe-range validation and farming detection."
      >
        {canManage && (
          <Button size="sm" onClick={() => openEditor(null)}>
            New mission
          </Button>
        )}
      </PageHeader>

      {metrics ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatCard label="Completion rate" value={`${metrics.completionRatePct}%`} />
          <StatCard label="Avg tasks / user" value={metrics.avgTasksPerUser} />
          <StatCard label="Rewards today" value={metrics.rewardsIssuedToday.toLocaleString()} />
          <StatCard
            label="Farming flags"
            value={metrics.suspiciousFarmingFlags}
            tone={metrics.suspiciousFarmingFlags > 0 ? "warn" : "default"}
            hint="suspicious activity"
          />
          <StatCard label="Daily prep cap" value={metrics.dailyPrepCap} hint="MAX_DAILY_PREP" />
          <StatCard label="Combat boost cap" value={`${metrics.maxEffectiveCombatBoostPct}%`} hint="max effective" />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Loading metrics…</p>
      )}

      {metrics ? <PrepDistribution metrics={metrics} /> : null}

      <div className="mt-6">
        <DataTable
          columns={missionColumns(openEditor, canManage)}
          data={missions ?? []}
          emptyMessage={missions ? "No missions configured." : "Loading missions…"}
        />
      </div>

      <MissionEditorDialog mission={editing} open={editorOpen} onOpenChange={setEditorOpen} onSaved={load} />
    </div>
  );
}

export default function TasksPage() {
  return (
    <PermissionGate permission="tasks.view">
      <Tasks />
    </PermissionGate>
  );
}
