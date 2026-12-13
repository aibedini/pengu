"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { adjustGoods, finishBuild, getPlayerGame, GOODS, releaseFromJail, renamePlayer, resetHeat, type Good } from "@/lib/game-api";
import { buildingName, dateTime, districtName, familyRoleName, goodName, num, relative } from "@/lib/fa";
import { useSession } from "@/lib/session";
import { ReasonDialog } from "@/components/reason-dialog";
import { ErrorBox, Loading, useAsync } from "@/components/async";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

function GoodsDialog({ userId, username, onDone }: { userId: string; username: string; onDone: () => void }) {
  const [amounts, setAmounts] = useState<Record<Good, string>>({ fish: "", ice: "", pearls: "", contraband: "", arms: "" });
  const goods = Object.fromEntries(
    GOODS.map((g) => [g, Math.trunc(Number(amounts[g] || 0))]).filter(([, v]) => v),
  ) as Partial<Record<Good, number>>;
  const parts = Object.entries(goods).map(([k, v]) => `${v! > 0 ? "+" : "−"}${num(Math.abs(v!))} ${goodName[k]}`);
  return (
    <ReasonDialog
      trigger={<Button size="sm">ماهی و کالا بده یا بگیر</Button>}
      title={`ماهی و کالای ${username}`}
      description="عدد مثبت یعنی بده، عدد منفی یعنی کم کن. هر کدام حداکثر یک میلیون."
      consequence={
        parts.length
          ? `${parts.join("، ")} در مخفیگاهی که ${username} الان از آن استفاده می‌کند. برای هدیه یک خبر می‌گیرد. سکه و قدرت مبارزه عوض نمی‌شود.`
          : "هنوز عددی ننوشته‌اید."
      }
      confirmLabel="ثبت کن"
      onConfirm={async (p) => {
        if (!parts.length) throw new Error("دست‌کم یک عدد بنویسید.");
        await adjustGoods(userId, goods, p);
        toast.success("انجام شد");
        onDone();
      }}
    >
      <div className="grid grid-cols-5 gap-2">
        {GOODS.map((g) => (
          <div key={g} className="space-y-1">
            <Label className="text-xs">{goodName[g]}</Label>
            <Input inputMode="numeric" dir="ltr" placeholder="0" value={amounts[g]} onChange={(e) => setAmounts({ ...amounts, [g]: e.target.value.replace(/[^\d-]/g, "") })} />
          </div>
        ))}
      </div>
    </ReasonDialog>
  );
}

function RenameDialog({ userId, username, onDone }: { userId: string; username: string; onDone: () => void }) {
  const [name, setName] = useState("");
  return (
    <ReasonDialog
      trigger={<Button size="sm" variant="outline">عوض کردن اسم</Button>}
      title={`اسم تازه برای ${username}`}
      description="برای اسم زشت، توهین‌آمیز یا اسمی که خودش را جای تیم بازی جا می‌زند. ۳ تا ۲۴ حرف."
      consequence={`اسم بازیکن همه‌جا (رده‌بندی، چت، باند) «${name || "…"}» می‌شود و یک خبر می‌گیرد که چرا. با همان رمز قبلی ولی اسم تازه وارد می‌شود.`}
      confirmLabel="عوض کن"
      onConfirm={async (p) => {
        await renamePlayer(userId, name.trim(), p);
        toast.success("اسم عوض شد");
        onDone();
      }}
    >
      <div className="space-y-1">
        <Label>اسم تازه</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="مثلاً Penguin-4821" />
      </div>
    </ReasonDialog>
  );
}

export function GameTab({ userId, onRenamed }: { userId: string; onRenamed: () => void }) {
  const { can } = useSession();
  const game = useAsync(() => getPlayerGame(userId), [userId]);
  const [now] = useState(() => Date.now());
  const g = game.data;
  if (game.error) return <ErrorBox message={game.error} onRetry={game.reload} />;
  if (!g) return <Loading />;
  const building = g.hideouts.find((h) => h.build);
  const jailed = g.crime?.jailUntil && new Date(g.crime.jailUntil).getTime() > now;

  return (
    <div className="space-y-4">
      <div data-tour="player-game-tools" className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/20 p-3">
        <span className="me-2 text-sm text-muted-foreground">ابزارهای گیم‌مستر:</span>
        {can("economy.goods") ? <GoodsDialog userId={userId} username={g.username} onDone={game.reload} /> : null}
        {can("game.manage") ? (
          <>
            <ReasonDialog
              trigger={<Button size="sm" variant="outline" disabled={!building}>تمام کردن ساخت</Button>}
              title="ساختمانی که در حال ساخت است، همین الان تمام شود؟"
              description={building?.build ? `${buildingName[building.build.building] ?? building.build.building} تا سطح ${num(building.build.targetLevel)} — ${relative(building.build.finishesAt)} تمام می‌شد.` : ""}
              consequence="ساختمان در چند ثانیه به سطح تازه می‌رسد، انگار زمانش تمام شده. هزینه‌ای که بازیکن داده برنمی‌گردد."
              confirmLabel="تمام کن"
              onConfirm={async (p) => {
                await finishBuild(userId, p);
                toast.success("ساخت تمام شد");
                game.reload();
              }}
            />
            <ReasonDialog
              trigger={<Button size="sm" variant="outline" disabled={!jailed}>آزادی از زندان</Button>}
              title={`آزادی ${g.username} از زندان`}
              description="مثلاً وقتی باگ او را زندانی کرده."
              consequence="همین الان آزاد می‌شود و می‌تواند دوباره کار کند."
              confirmLabel="آزاد کن"
              onConfirm={async (p) => {
                await releaseFromJail(userId, p);
                toast.success("آزاد شد");
                game.reload();
              }}
            />
            <ReasonDialog
              trigger={<Button size="sm" variant="outline" disabled={!g.crime?.heat}>صفر کردن حساسیت پلیس</Button>}
              title="حساسیت پلیس صفر شود؟"
              description={`الان ${num(g.crime?.heat ?? 0)}٪ است.`}
              consequence="احتمال زندان رفتن در کار بعدی به کمترین حد برمی‌گردد."
              confirmLabel="صفر کن"
              onConfirm={async (p) => {
                await resetHeat(userId, p);
                toast.success("صفر شد");
                game.reload();
              }}
            />
          </>
        ) : null}
        {can("moderation.act") ? <RenameDialog userId={userId} username={g.username} onDone={() => { game.reload(); onRenamed(); }} /> : null}
        {!can("economy.goods") && !can("game.manage") && !can("moderation.act") ? (
          <span className="text-xs text-muted-foreground">نقش شما فقط اجازه‌ی دیدن دارد.</span>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        {g.banned ? <Badge variant="destructive">بن است</Badge> : null}
        {g.muted ? <Badge className="bg-amber-500/20 text-amber-300">ساکت است</Badge> : null}
        {g.family ? (
          <Link href={`/game/families/${g.family.id}`}>
            <Badge variant="outline">باند {g.family.name} [{g.family.tag}]، {familyRoleName[g.family.role]}</Badge>
          </Link>
        ) : (
          <Badge variant="outline">بی‌باند</Badge>
        )}
        {g.vipUntil && new Date(g.vipUntil).getTime() > now ? <Badge variant="outline">VIP تا {dateTime(g.vipUntil)}</Badge> : null}
        {g.streak ? <Badge variant="outline">{num(g.streak.current)} روز پشت سر هم (بهترین {num(g.streak.best)})</Badge> : null}
        <Badge variant="outline">{num(g.achievements)} مدال</Badge>
        <Badge variant="outline">{num(g.friends)} رفیق</Badge>
        {g.bountyOnThem ? <Badge variant="outline" className="text-amber-300">{num(g.bountyOnThem)} ماهی جایزه روی سرش</Badge> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">کار خلاف و زندان</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-sm">
            {g.crime ? (
              <>
                <div>انرژی: <b>{num(g.crime.energy)}</b></div>
                <div>حساسیت پلیس: <b>{num(g.crime.heat)}٪</b></div>
                <div>زندان: <b>{jailed ? `تا ${relative(g.crime.jailUntil)}` : "آزاد"}</b></div>
                <div>دفعه‌های زندان: <b>{num(g.crime.jailCount)}</b></div>
              </>
            ) : (
              <p className="col-span-2 text-muted-foreground">هنوز هیچ کار خلافی نکرده.</p>
            )}
          </CardContent>
        </Card>
        {g.hideouts.map((h) => (
          <Card key={h.id} className="lg:col-span-1">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                {h.name} <span className="text-xs font-normal text-muted-foreground">· {districtName(h.district)}</span>
                {h.isHome ? <Badge variant="secondary" className="text-[10px]">خانه‌ی اصلی</Badge> : null}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid grid-cols-5 gap-1 text-center">
                {GOODS.map((k) => (
                  <div key={k} className="rounded border p-1">
                    <div className="font-semibold">{num(h.stock[k])}</div>
                    <div className="text-[10px] text-muted-foreground">{goodName[k]}</div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">موجودی انبار تا {dateTime(h.stockAt)}؛ تولید از آن به بعد وقتی بازیکن بیاید حساب می‌شود.</p>
              <div className="flex flex-wrap gap-1">
                {h.buildings.map((b) => (
                  <Badge key={b.slot} variant="outline" className="text-[11px]">
                    {buildingName[b.building] ?? b.building} {num(b.level)}
                  </Badge>
                ))}
              </div>
              {h.build ? (
                <p className="text-xs text-sky-300">
                  در حال ساخت: {buildingName[h.build.building] ?? h.build.building} تا سطح {num(h.build.targetLevel)} — {relative(h.build.finishesAt)}
                </p>
              ) : null}
            </CardContent>
          </Card>
        ))}
        {!g.hideouts.length ? <p className="text-sm text-muted-foreground">این بازیکن هنوز مخفیگاه نساخته.</p> : null}
      </div>
    </div>
  );
}
