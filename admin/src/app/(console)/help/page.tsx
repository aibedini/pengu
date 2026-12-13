"use client";

import Link from "next/link";
import { CheckCircle2, PlayCircle, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { TOURS, WELCOME_TOUR } from "@/lib/tours";
import { useTour } from "@/components/tour";
import { PageHeader } from "@/components/page-header";
import { Explain } from "@/components/async";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const GLOSSARY: { word: string; meaning: string }[] = [
  { word: "سکه", meaning: "پول واقعی بازی (هر سکه هزار تومان). فقط از راه دفتر حساب جابه‌جا می‌شود و هیچ‌وقت قدرت مبارزه نمی‌خرد." },
  { word: "ماهی", meaning: "پول خیابان. با کار و مبارزه به دست می‌آید و خرج ساختن و جایزه و وثیقه می‌شود. پول واقعی نیست." },
  { word: "کالا", meaning: "یخ، مروارید، جنس قاچاق و اسلحه. هر محله یکی را بیشتر تولید می‌کند و در بازار معامله می‌شود." },
  { word: "مخفیگاه", meaning: "خانه‌ی هر بازیکن در یک محله با ۱۲ زمین برای ساختمان. می‌شود دومی هم داشت." },
  { word: "باند", meaning: "گروهی از بازیکن‌ها با رئیس، معاون و اعضا. با هم سرقت می‌زنند و به ساختِ هم کمک می‌کنند." },
  { word: "مبارزه‌ی شب", meaning: "هر شب پنگوئن‌ها با نقشه‌ای که چیده‌اند جفت‌جفت مبارزه می‌کنند. نتیجه را فقط سرور حساب می‌کند." },
  { word: "جایزه‌ی سر", meaning: "ماهی‌ای که یک بازیکن روی سر برنده‌ی دیشب می‌گذارد؛ هر کس او را در خیابان بزند، می‌برد." },
  { word: "حساسیت پلیس", meaning: "هر کار خلاف حساسیت را بالا می‌برد؛ هر چه بالاتر، احتمال زندان بیشتر. کم‌کم خودش پایین می‌آید." },
  { word: "پاس فصل", meaning: "با بازی کردن امتیاز می‌گیری و جایزه باز می‌کنی. نسخه‌ی طلایی‌اش با سکه خریده می‌شود و فقط جایزه‌ی ظاهری بیشتر می‌دهد." },
  { word: "کارنامه‌ی مدیرها", meaning: "دفتر پاک‌نشدنی همه‌ی کارهای مدیرها با دلیل." },
];

export default function HelpPage() {
  const { start, seen, resetAll } = useTour();
  return (
    <div>
      <PageHeader title="راهنما و آموزش" description="همه‌ی آموزش‌های پنل یک‌جا. هر کدام را بزنید، از اول نشان داده می‌شود.">
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={async () => {
            await resetAll();
            toast.success("از این به بعد آموزش هر صفحه دوباره خودش باز می‌شود");
          }}
        >
          <RotateCcw className="size-3.5" /> همه‌ی آموزش‌ها را از اول نشان بده
        </Button>
      </PageHeader>
      <Explain>
        اولین بار که هر صفحه را باز کنید، آموزش کوتاهش خودش باز می‌شود. هر وقت هم خواستید، دکمه‌ی «راهنمای این صفحه» بالای صفحه را بزنید.
        در هر آموزش، کادر زرد «چه می‌شود؟» می‌گوید آن دکمه در بازی چه چیزی را عوض می‌کند.
      </Explain>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {TOURS.map((t) => (
          <Card key={t.id} className={t.id === WELCOME_TOUR ? "border-sky-500/40 md:col-span-2 xl:col-span-3" : undefined}>
            <CardContent className="flex items-start justify-between gap-3 py-4">
              <div>
                <div className="flex items-center gap-1.5 font-medium">
                  {t.title}
                  {seen.has(t.id) ? <CheckCircle2 className="size-3.5 text-emerald-400" aria-label="دیده شده" /> : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{t.summary}</p>
                {t.id !== WELCOME_TOUR && t.path !== "/" && !t.path.endsWith("/") ? (
                  <Link href={t.path} className="mt-1 inline-block text-xs text-sky-300 hover:underline">
                    رفتن به صفحه
                  </Link>
                ) : null}
              </div>
              <Button size="sm" variant="ghost" className="shrink-0 gap-1" onClick={() => start(t.id)}>
                <PlayCircle className="size-4" /> نشان بده
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-sm">واژه‌نامه‌ی بازی</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 md:grid-cols-2">
            {GLOSSARY.map((g) => (
              <div key={g.word} className="rounded-md border p-3">
                <dt className="font-medium">{g.word}</dt>
                <dd className="mt-1 text-sm leading-7 text-muted-foreground">{g.meaning}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-sm">قانون‌هایی که پنل هیچ‌وقت زیر پا نمی‌گذارد</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="list-disc space-y-1.5 ps-5 text-sm leading-7 text-muted-foreground">
            <li>هر کاری که چیزی را عوض کند دلیل می‌خواهد و در کارنامه‌ی مدیرها ثبت می‌شود.</li>
            <li>سکه بدون ردیف دفتر حساب جابه‌جا نمی‌شود؛ ماهی و کالا فقط از راه همان سیستمی که بازی خودش استفاده می‌کند.</li>
            <li>نتیجه‌ی مبارزه را فقط سرور حساب می‌کند و هیچ مدیری عوضش نمی‌کند.</li>
            <li>هیچ مدیری مستقیم به پایگاه داده دست نمی‌زند؛ همه‌چیز از راه همین دکمه‌ها.</li>
            <li>سرور هر بار دوباره بررسی می‌کند که نقش شما اجازه‌ی آن کار را دارد یا نه.</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
