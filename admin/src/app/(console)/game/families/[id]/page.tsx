"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { editFamily, getFamily, kickFromFamily, makeBoss, type FamilyDetail } from "@/lib/game-api";
import { dateOnly, dateTime, districtName, familyRoleName, goodsLine, heistName, num } from "@/lib/fa";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { PermissionGate } from "@/components/permission-gate";
import { ReasonDialog } from "@/components/reason-dialog";
import { StatusBadge } from "@/components/status-badge";
import { ErrorBox, Loading, useAsync } from "@/components/async";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

function EditFamily({ family, onDone }: { family: FamilyDetail; onDone: () => void }) {
  const [name, setName] = useState(family.name);
  const [tag, setTag] = useState(family.tag);
  const [motto, setMotto] = useState(family.motto);
  const [open, setOpen] = useState(family.open);
  return (
    <ReasonDialog
      trigger={<Button size="sm" data-tour="family-edit">ویرایش باند</Button>}
      title={`ویرایش باند ${family.name}`}
      description="اسم ۳ تا ۲۴ حرف، نشان ۲ تا ۴ حرف، شعار تا ۱۲۰ حرف."
      consequence="همه‌ی شهر اسم و نشان تازه را همان لحظه می‌بینند. اسم و نشان نباید مال باند دیگری باشد."
      confirmLabel="ذخیره"
      onConfirm={async (p) => {
        await editFamily(family.id, { name, tag, motto, open }, p);
        toast.success("باند به‌روز شد");
        onDone();
      }}
    >
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-2 space-y-1">
          <Label>اسم</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label>نشان</Label>
          <Input value={tag} onChange={(e) => setTag(e.target.value)} />
        </div>
      </div>
      <div className="space-y-1">
        <Label>شعار</Label>
        <Input value={motto} onChange={(e) => setMotto(e.target.value)} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> عضوگیری باز باشد
      </label>
    </ReasonDialog>
  );
}

function Family() {
  const { id } = useParams<{ id: string }>();
  const { can } = useSession();
  const fam = useAsync(() => getFamily(id), [id]);
  const f = fam.data;
  const manage = can("game.manage");
  if (fam.error) return <ErrorBox message={fam.error} onRetry={fam.reload} />;
  if (!f) return <Loading />;

  return (
    <div>
      <Link href="/game/families" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowRight className="size-3.5" /> همه‌ی باندها
      </Link>
      <PageHeader title={`${f.name} [${f.tag}]`} description={`${districtName(f.district)}، ساخته‌شده ${dateOnly(f.createdAt)}، ${f.open ? "عضوگیری باز" : "عضوگیری بسته"}، ${num(f.requests)} درخواست عضویت`}>
        {manage ? <EditFamily family={f} onDone={fam.reload} /> : null}
      </PageHeader>
      {f.motto ? <p className="mb-4 text-sm text-muted-foreground">شعار: «{f.motto}»</p> : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card data-tour="family-members">
          <CardHeader>
            <CardTitle className="text-sm">اعضا ({num(f.members.length)})</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>بازیکن</TableHead>
                  <TableHead>نقش</TableHead>
                  <TableHead>سطح</TableHead>
                  <TableHead>از</TableHead>
                  {manage ? <TableHead /> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {f.members.map((m) => (
                  <TableRow key={m.userId}>
                    <TableCell>
                      <Link className="font-medium hover:underline" href={`/players/${m.userId}`}>
                        {m.username}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant={m.role === "BOSS" ? "default" : "outline"}>{familyRoleName[m.role]}</Badge>
                    </TableCell>
                    <TableCell>{num(m.level)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{dateOnly(m.joinedAt)}</TableCell>
                    {manage ? (
                      <TableCell>
                        {m.role !== "BOSS" ? (
                          <div className="flex justify-end gap-1">
                            <ReasonDialog
                              trigger={<Button size="xs" variant="outline">رئیسش کن</Button>}
                              title={`${m.username} رئیس باند شود؟`}
                              description="مثلاً وقتی رئیس بازی را ول کرده و باند بی‌صاحب مانده."
                              consequence="رئیس فعلی معاون می‌شود و این بازیکن همه‌ی اختیارات رئیس را می‌گیرد."
                              confirmLabel="رئیسش کن"
                              onConfirm={async (p) => {
                                await makeBoss(f.id, m.userId, p);
                                toast.success("رئیس عوض شد");
                                fam.reload();
                              }}
                            />
                            <ReasonDialog
                              trigger={<Button size="xs" variant="destructive">بیرونش کن</Button>}
                              title={`${m.username} از باند بیرون برود؟`}
                              description="برای عضوی که مزاحم است یا با حساب دیگرش تقلب می‌کند."
                              consequence="از باند بیرون می‌آید، از سرقتی که هنوز شروع نشده کنار می‌رود و یک خبر می‌گیرد. می‌تواند بعداً دوباره درخواست بدهد."
                              confirmLabel="بیرونش کن"
                              destructive
                              onConfirm={async (p) => {
                                await kickFromFamily(f.id, m.userId, p);
                                toast.success("بیرون رفت");
                                fam.reload();
                              }}
                            />
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">برای بیرون کردن رئیس، اول یکی دیگر را رئیس کنید</span>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">سرقت‌های اخیر</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {f.heists.length === 0 ? <p className="text-muted-foreground">این باند هنوز سرقتی نزده.</p> : null}
            {f.heists.map((h) => (
              <div key={h.id} className="flex items-center justify-between rounded-md border p-2">
                <div>
                  <div className="font-medium">{heistName[h.kind] ?? h.kind}</div>
                  <div className="text-xs text-muted-foreground">
                    {dateTime(h.createdAt)}، {num(typeof h.crew === "number" ? h.crew : h.crew.length)} نفر
                    {h.chance != null ? `، شانس ${num(h.chance)}٪` : ""}
                    {h.loot ? `، غنیمت: ${goodsLine(h.loot)}` : ""}
                  </div>
                </div>
                <StatusBadge value={h.status === "DONE" ? (h.success ? "DONE" : "FAILED") : h.status} />
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="xl:col-span-2" data-tour="family-chat">
          <CardHeader>
            <CardTitle className="text-sm">چت باند (۵۰ پیام آخر)</CardTitle>
          </CardHeader>
          <CardContent className="max-h-96 space-y-1.5 overflow-y-auto text-sm">
            {f.chat.length === 0 ? <p className="text-muted-foreground">چت این باند خالی است.</p> : null}
            {f.chat.map((m) => (
              <div key={m.id} className="rounded-md bg-muted/30 px-3 py-1.5">
                <span className="font-medium">{m.sender ?? "بازیکن پاک‌شده"}: </span>
                {m.body}
                <span className="ms-2 text-[11px] text-muted-foreground">{dateTime(m.createdAt)}</span>
              </div>
            ))}
            {f.chat.length ? (
              <p className="pt-2 text-xs text-muted-foreground">
                پیام بد دیدید؟ در صفحه‌ی <Link className="underline" href="/moderation?channel=family">چت‌ها</Link> پاکش کنید.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function FamilyPage() {
  return (
    <PermissionGate permission="game.view">
      <Family />
    </PermissionGate>
  );
}
