"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { cancelGameEvent, createGameEvent, getGameEvents } from "@/lib/mock/api-ext";
import type { GameEventRow, NewGameEvent } from "@/lib/types-ext";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { ReasonDialog } from "@/components/reason-dialog";
import { PermissionGate } from "@/components/permission-gate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const KINDS: { value: NewGameEvent["kind"]; label: string }[] = [
  { value: "street_fish", label: "مبارزه‌ی خیابانی: ماهی بیشتر" },
  { value: "job_fish", label: "کار خلاف: ماهی بیشتر" },
  { value: "heist_loot", label: "سرقت باندی: غنیمت بیشتر" },
  { value: "bounty_hunt", label: "شکار جایزه: ماهی بیشتر" },
];

/** Next Friday 18:00 local to Sunday 23:59: the default weekend window. */
function nextWeekend(): { start: string; end: string } {
  const d = new Date();
  d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7));
  d.setHours(18, 0, 0, 0);
  const e = new Date(d);
  e.setDate(d.getDate() + 2);
  e.setHours(23, 59, 0, 0);
  const local = (x: Date) => new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  return { start: local(d), end: local(e) };
}

function status(e: GameEventRow): string {
  if (e.cancelledAt) return "Cancelled";
  const now = Date.now();
  if (now < Date.parse(e.startsAt)) return "Scheduled";
  if (now < Date.parse(e.endsAt)) return "Running";
  return "Ended";
}

function Events() {
  const { session, can } = useSession();
  const canManage = can("tasks.manage");
  const [rows, setRows] = useState<GameEventRow[] | null>(null);
  const weekend = nextWeekend();
  const [form, setForm] = useState({ kind: "street_fish" as NewGameEvent["kind"], title: "آخر هفته‌ی داغ", multiplier: 200, goal: 30, startsAt: weekend.start, endsAt: weekend.end });
  const admin = session ? { adminId: session.adminId, displayName: session.displayName } : null;

  const load = useCallback(() => getGameEvents().then(setRows), []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader title="رویدادها" description="رویدادهای آخر هفته: ماهیِ یک کار چند برابر می‌شود و هر کس به هدف برسد یک قاب نمایشی می‌گیرد. هیچ‌وقت سکه یا قدرت مبارزه نمی‌دهد." />

      {canManage && admin && (
        <Card className="mb-6" data-tour="events-form">
          <CardHeader>
            <CardTitle>ساختن رویداد تازه</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="ev-kind">کار</Label>
              <select
                id="ev-kind"
                className="h-9 w-full rounded-md border border-input bg-transparent px-2 text-sm"
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value as NewGameEvent["kind"] })}
              >
                {KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="ev-title">عنوان (بازیکن‌ها می‌بینند)</Label>
              <Input id="ev-title" value={form.title} maxLength={80} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ev-mult">ضریب ماهی، درصد (۱۰۰ تا ۳۰۰)</Label>
              <Input id="ev-mult" type="number" min={100} max={300} step={25} value={form.multiplier} onChange={(e) => setForm({ ...form, multiplier: Number(e.target.value) })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ev-goal">هدف، امتیاز رویداد</Label>
              <Input id="ev-goal" type="number" min={1} max={10000} value={form.goal} onChange={(e) => setForm({ ...form, goal: Number(e.target.value) })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ev-start">شروع (به وقت شما)</Label>
              <Input id="ev-start" type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ev-end">پایان (حداکثر ۱۴ روز بعد)</Label>
              <Input id="ev-end" type="datetime-local" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} />
            </div>
            <div className="md:col-span-2">
              <ReasonDialog
                trigger={<Button>ساختن رویداد</Button>}
                title="ساختن رویداد"
                description="بازیکن‌ها از زمان شروع آن را در بازی می‌بینند."
                confirmLabel="بساز"
                onConfirm={async (payload) => {
                  await createGameEvent(
                    { ...form, startsAt: new Date(form.startsAt).toISOString(), endsAt: new Date(form.endsAt).toISOString() },
                    admin,
                    payload
                  );
                  toast.success("رویداد ساخته شد");
                  await load();
                }}
              />
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>همه‌ی رویدادها</CardTitle>
        </CardHeader>
        <CardContent>
          {!rows ? (
            <p className="text-sm text-muted-foreground">یک لحظه…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">هنوز رویدادی نساخته‌اید.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-2">عنوان</th>
                  <th>کار</th>
                  <th>ضریب</th>
                  <th>هدف</th>
                  <th>کی</th>
                  <th>بازیکن‌ها</th>
                  <th>وضعیت</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => {
                  const st = status(e);
                  return (
                    <tr key={e.id} className="border-t border-border">
                      <td className="py-2">{e.title}</td>
                      <td>{KINDS.find((k) => k.value === e.kind)?.label ?? e.kind}</td>
                      <td>{e.multiplier}%</td>
                      <td>{e.goal}</td>
                      <td className="whitespace-nowrap">
                        {new Date(e.startsAt).toLocaleString("fa-IR")} → {new Date(e.endsAt).toLocaleString("fa-IR")}
                      </td>
                      <td>
                        {e.players} ({e.claimed} claimed)
                      </td>
                      <td>{st}</td>
                      <td className="text-right">
                        {canManage && admin && (st === "Scheduled" || st === "Running") && (
                          <ReasonDialog
                            trigger={
                              <Button size="sm" variant="destructive">
                                بی‌خیال
                              </Button>
                            }
                            title={`Cancel ${e.title}`}
                            description="رویداد لغوشده دیگر ضریب نمی‌دهد و جایزه‌ای هم نمی‌دهد."
                            confirmLabel="لغو رویداد"
                            destructive
                            onConfirm={async (payload) => {
                              await cancelGameEvent(e.id, admin, payload);
                              toast.success("رویداد لغو شد");
                              await load();
                            }}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function EventsPage() {
  return (
    <PermissionGate permission="tasks.view">
      <Events />
    </PermissionGate>
  );
}
