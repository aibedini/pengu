"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { cancelBounty, cancelHeist, getBounties, getHeists, getJail, releaseFromJail } from "@/lib/game-api";
import { dateTime, goodsLine, heistName, num, relative } from "@/lib/fa";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { PermissionGate } from "@/components/permission-gate";
import { ReasonDialog } from "@/components/reason-dialog";
import { StatusBadge } from "@/components/status-badge";
import { Empty, ErrorBox, Explain, Loading, useAsync } from "@/components/async";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const P = ({ id, name }: { id?: string; name: string | null | undefined }) =>
  id ? (
    <Link href={`/players/${id}`} className="font-medium hover:underline">
      {name}
    </Link>
  ) : (
    <span>{name ?? "—"}</span>
  );

function Bounties() {
  const { can } = useSession();
  const [all, setAll] = useState(false);
  const list = useAsync(() => getBounties(all ? "ALL" : "OPEN"), [all]);
  return (
    <div data-tour="street-bounties">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">بازیکنی که دیشب شکست خورده، می‌تواند روی سر برنده ماهی جایزه بگذارد. هر کس برنده را در خیابان شکست بدهد جایزه را می‌برد.</p>
        <Button size="sm" variant="outline" onClick={() => setAll(!all)}>
          {all ? "فقط بازها" : "همه، با گذشته"}
        </Button>
      </div>
      {list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : null}
      {!list.data ? (
        <Loading />
      ) : !list.data.length ? (
        <Empty>الان هیچ جایزه‌ای باز نیست.</Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>گذارنده</TableHead>
              <TableHead>روی سرِ</TableHead>
              <TableHead>ماهی</TableHead>
              <TableHead>وضعیت</TableHead>
              <TableHead>شکارچی</TableHead>
              <TableHead>تمام می‌شود</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.map((b) => (
              <TableRow key={b.id}>
                <TableCell><P id={b.placerId} name={b.placer} /></TableCell>
                <TableCell><P id={b.targetId} name={b.target} /></TableCell>
                <TableCell>{num(b.fish)}</TableCell>
                <TableCell><StatusBadge value={b.status} /></TableCell>
                <TableCell>{b.hunter ?? "—"}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{b.status === "OPEN" ? relative(b.expiresAt) : dateTime(b.closedAt)}</TableCell>
                <TableCell className="text-end">
                  {b.status === "OPEN" && can("game.manage") ? (
                    <ReasonDialog
                      trigger={<Button size="xs" variant="outline">لغو و پس دادن ماهی</Button>}
                      title={`لغو جایزه‌ی ${num(b.fish)} ماهی روی سر ${b.target}`}
                      description="برای جایزه‌ای که با اشتباه یا برای آزار یک نفر گذاشته شده."
                      consequence={`جایزه بسته می‌شود و ${num(b.fish)} ماهی به ${b.placer} برمی‌گردد. ${b.placer} یک خبر می‌گیرد.`}
                      confirmLabel="لغو کن"
                      onConfirm={async (p) => {
                        await cancelBounty(b.id, p);
                        toast.success("جایزه لغو شد و ماهی برگشت");
                        list.reload();
                      }}
                    />
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function Heists() {
  const { can } = useSession();
  const [all, setAll] = useState(false);
  const list = useAsync(() => getHeists(all), [all]);
  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">باندها با هم دستبرد می‌زنند: راننده، زورگیر و دیده‌بان. سرقت چند ساعت طول می‌کشد و آخرش یا غنیمت می‌دهد یا لو می‌رود.</p>
        <Button size="sm" variant="outline" onClick={() => setAll(!all)}>
          {all ? "فقط در جریان‌ها" : "همه، با گذشته"}
        </Button>
      </div>
      {list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : null}
      {!list.data ? (
        <Loading />
      ) : !list.data.length ? (
        <Empty>الان هیچ سرقتی در جریان نیست.</Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>باند</TableHead>
              <TableHead>هدف</TableHead>
              <TableHead>وضعیت</TableHead>
              <TableHead>گروه</TableHead>
              <TableHead>شانس</TableHead>
              <TableHead>پایان / غنیمت</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.map((h) => (
              <TableRow key={h.id}>
                <TableCell>
                  <Link href={`/game/families/${h.familyId}`} className="font-medium hover:underline">
                    {h.family} [{h.tag}]
                  </Link>
                </TableCell>
                <TableCell>{heistName[h.kind] ?? h.kind}</TableCell>
                <TableCell><StatusBadge value={h.status === "DONE" ? (h.success ? "DONE" : "FAILED") : h.status} /></TableCell>
                <TableCell className="text-xs">{Array.isArray(h.crew) ? h.crew.map((c) => c.username).join("، ") || "—" : num(h.crew)}</TableCell>
                <TableCell>{h.chance != null ? `${num(h.chance)}٪` : "—"}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{h.loot ? goodsLine(h.loot) : h.endsAt ? relative(h.endsAt) : "هنوز شروع نشده"}</TableCell>
                <TableCell className="text-end">
                  {(h.status === "PLANNING" || h.status === "RUNNING") && can("game.manage") ? (
                    <ReasonDialog
                      trigger={<Button size="xs" variant="destructive">لغو سرقت</Button>}
                      title={`لغو سرقت ${h.family}`}
                      description="برای سرقتی که گیر کرده یا با تقلب (چند حساب یک نفر) چیده شده."
                      consequence="سرقت لغو می‌شود و هیچ‌کس غنیمتی نمی‌گیرد. باند می‌تواند بعداً سرقت تازه بچیند."
                      confirmLabel="لغو کن"
                      destructive
                      onConfirm={async (p) => {
                        await cancelHeist(h.id, p);
                        toast.success("سرقت لغو شد");
                        list.reload();
                      }}
                    />
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function Jail() {
  const { can } = useSession();
  const list = useAsync(getJail, []);
  return (
    <div>
      <p className="mb-3 text-sm text-muted-foreground">کسی که در کار خلاف گیر بیفتد چند دقیقه تا چند ساعت زندان می‌رود. رفیق‌ها یا باندش می‌توانند با ماهی وثیقه بدهند.</p>
      {list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : null}
      {!list.data ? (
        <Loading />
      ) : !list.data.length ? (
        <Empty>الان کسی زندان نیست.</Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>بازیکن</TableHead>
              <TableHead>آزاد می‌شود</TableHead>
              <TableHead>دفعه‌های زندان</TableHead>
              <TableHead>حساسیت پلیس</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.map((j) => (
              <TableRow key={j.userId}>
                <TableCell><P id={j.userId} name={j.username} /></TableCell>
                <TableCell>{relative(j.jailUntil)}</TableCell>
                <TableCell>{num(j.jailCount)}</TableCell>
                <TableCell>{num(j.heat)}٪</TableCell>
                <TableCell className="text-end">
                  {can("game.manage") ? (
                    <ReasonDialog
                      trigger={<Button size="xs" variant="outline">آزادش کن</Button>}
                      title={`آزادی ${j.username} از زندان`}
                      description="مثلاً وقتی باگ او را زندانی کرده یا به‌عنوان جبران."
                      consequence="همین الان آزاد می‌شود و می‌تواند دوباره کار کند. حساسیت پلیسش عوض نمی‌شود."
                      confirmLabel="آزاد کن"
                      onConfirm={async (p) => {
                        await releaseFromJail(j.userId, p);
                        toast.success("آزاد شد");
                        list.reload();
                      }}
                    />
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function Street() {
  return (
    <div>
      <PageHeader title="خیابان" description="جایزه‌هایی که روی سر بازیکن‌هاست، سرقت‌های باندی و زندانی‌ها." />
      <Explain>هر دکمه‌ای این‌جا قانون عادی بازی را دور می‌زند. فقط وقتی دلیل روشن دارید (باگ، تقلب، آزار) استفاده کنید؛ دلیلتان ثبت می‌شود.</Explain>
      <Tabs defaultValue="bounties">
        <TabsList data-tour="street-tabs">
          <TabsTrigger value="bounties">جایزه‌ی سر</TabsTrigger>
          <TabsTrigger value="heists">سرقت‌ها</TabsTrigger>
          <TabsTrigger value="jail">زندان</TabsTrigger>
        </TabsList>
        <TabsContent value="bounties" className="mt-4"><Bounties /></TabsContent>
        <TabsContent value="heists" className="mt-4"><Heists /></TabsContent>
        <TabsContent value="jail" className="mt-4"><Jail /></TabsContent>
      </Tabs>
    </div>
  );
}

export default function StreetPage() {
  return (
    <PermissionGate permission="game.view">
      <Street />
    </PermissionGate>
  );
}
