"use client";

import Link from "next/link";
import { getDistricts, getGameOverview, getSeason } from "@/lib/game-api";
import { districtName, goodName, num, dateOnly } from "@/lib/fa";
import { PageHeader } from "@/components/page-header";
import { PermissionGate } from "@/components/permission-gate";
import { StatCard } from "@/components/stat-card";
import { ErrorBox, Explain, Loading, useAsync } from "@/components/async";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

function World() {
  const overview = useAsync(getGameOverview, []);
  const districts = useAsync(getDistricts, []);
  const season = useAsync(getSeason, []);
  const o = overview.data;

  return (
    <div>
      <PageHeader title="دنیای بازی" description="حال شهر پنگوئن‌ها همین الان: آدم‌ها، محله‌ها، باندها و فصل." />
      <Explain>
        این صفحه فقط نشان می‌دهد و چیزی را عوض نمی‌کند. برای کار روی یک باند به «باندها» بروید، برای جایزه و سرقت و زندان به
        «خیابان»، و برای یک بازیکن خاص به پرونده‌اش.
      </Explain>

      {overview.error ? <ErrorBox message={overview.error} onRetry={overview.reload} /> : null}
      {!o ? (
        <Loading rows={2} />
      ) : (
        <div data-tour="game-stats" className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          <StatCard label="همه‌ی بازیکن‌ها" value={num(o.players)} />
          <StatCard label="امروز آمده‌اند" value={num(o.activeToday)} tone="good" />
          <StatCard label="مخفیگاه‌ها" value={num(o.hideouts)} />
          <StatCard label="باندها" value={num(o.families)} hint={`${num(o.familyMembers)} عضو`} />
          <StatCard label="در حال ساخت" value={num(o.runningBuilds)} />
          <StatCard label="ماهی توی انبارها" value={num(o.fishInHideouts)} />
          <StatCard label="زندانی‌ها" value={num(o.jailedNow)} tone={o.jailedNow ? "warn" : "default"} />
          <StatCard label="جایزه‌های باز" value={num(o.openBounties)} hint={`${num(o.openBountyFish)} ماهی رو سرها`} />
          <StatCard label="سرقت‌های در جریان" value={num(o.activeHeists)} />
          <StatCard label="رویداد در جریان" value={num(o.liveEvents)} tone={o.liveEvents ? "good" : "default"} />
          <StatCard label="پیام‌های امروز" value={num(o.messagesToday)} />
          <StatCard label="بن / سکوت" value={`${num(o.bannedNow)} / ${num(o.mutedNow)}`} tone={o.bannedNow + o.mutedNow ? "bad" : "default"} />
        </div>
      )}

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" data-tour="game-districts">
          <CardHeader>
            <CardTitle className="text-sm">محله‌ها</CardTitle>
          </CardHeader>
          <CardContent>
            {districts.error ? <ErrorBox message={districts.error} onRetry={districts.reload} /> : null}
            {!districts.data ? (
              <Loading rows={2} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>محله</TableHead>
                    <TableHead>کار پرسود</TableHead>
                    <TableHead>سطح کارگاه محله</TableHead>
                    <TableHead>مخفیگاه</TableHead>
                    <TableHead>خانه‌ی اصلی</TableHead>
                    <TableHead>باند</TableHead>
                    <TableHead>چت امروز</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {districts.data.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell className="font-medium">{districtName(d.name)}</TableCell>
                      <TableCell>{goodName[d.racket] ?? d.racket}</TableCell>
                      <TableCell>{num(d.worksLevel)}</TableCell>
                      <TableCell>{num(d.hideouts)}</TableCell>
                      <TableCell>{num(d.homes)}</TableCell>
                      <TableCell>{num(d.families)}</TableCell>
                      <TableCell>{num(d.chatToday)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card data-tour="game-season">
          <CardHeader>
            <CardTitle className="text-sm">فصل و پاس فصل</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {season.error ? <ErrorBox message={season.error} onRetry={season.reload} /> : null}
            {!season.data ? (
              <Loading rows={1} />
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary">فصل {num(season.data.season)}</Badge>
                  <Badge variant="outline">تا {dateOnly(season.data.endsOn)}</Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-md border p-2">
                    <div className="text-lg font-semibold">{num(season.data.players)}</div>
                    <div className="text-[11px] text-muted-foreground">شرکت‌کننده</div>
                  </div>
                  <div className="rounded-md border p-2">
                    <div className="text-lg font-semibold text-amber-300">{num(season.data.premium)}</div>
                    <div className="text-[11px] text-muted-foreground">پاس طلایی</div>
                  </div>
                  <div className="rounded-md border p-2">
                    <div className="text-lg font-semibold">{num(season.data.pointsToday)}</div>
                    <div className="text-[11px] text-muted-foreground">امتیاز امروز</div>
                  </div>
                </div>
                <div>
                  <div className="mb-1 text-xs text-muted-foreground">بهترین‌های فصل</div>
                  <ol className="space-y-1">
                    {season.data.top.slice(0, 10).map((p, i) => (
                      <li key={p.userId} className="flex items-center justify-between">
                        <Link href={`/players/${p.userId}`} className="hover:underline">
                          {num(i + 1)}. {p.username} {p.premium ? "⭐" : ""}
                        </Link>
                        <span className="text-muted-foreground">{num(p.points)} امتیاز</span>
                      </li>
                    ))}
                    {!season.data.top.length ? <li className="text-muted-foreground">هنوز کسی امتیاز نگرفته.</li> : null}
                  </ol>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function GamePage() {
  return (
    <PermissionGate permission="game.view">
      <World />
    </PermissionGate>
  );
}
