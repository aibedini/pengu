"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Clock, Snowflake } from "lucide-react";

import { getAdmissionStatus, getMe, getPosition } from "@/lib/api";
import type { AdmissionCapacity, AdmissionPosition } from "@/lib/types";
import { mockLayers } from "@/lib/mock";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { PenguinRenderer } from "@/components/game/penguin-renderer";
import { num } from "@/lib/fa";

const admissionName = { WAITLISTED: "تو صف", INVITED: "دعوت شدی", ACTIVE: "فعال", SUSPENDED: "معلق" } as const;

/**
 * Landing / waitlist. Public — capacity works unauthenticated.
 * API-down renders the static hero without the live sections.
 */
export default function LandingPage() {
  const [capacity, setCapacity] = React.useState<AdmissionCapacity | null>(null);
  const [position, setPosition] = React.useState<AdmissionPosition | null>(null);
  const [authed, setAuthed] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cap = await getAdmissionStatus();
        if (!cancelled) setCapacity(cap);
      } catch {
        // API down — static fallback, landing must not crash
      }
      try {
        await getMe();
        const pos = await getPosition();
        if (!cancelled) {
          setAuthed(true);
          setPosition(pos);
        }
      } catch {
        // not signed in — CTA state
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="flex flex-1 flex-col gap-10 px-4 py-10">
      {/* Hero */}
      <section className="flex flex-col gap-5 animate-fade-up">
        <Badge variant="ice" className="w-fit">
          <Snowflake />
          هر شب ساعت ۰۰:۰۰ جنگ محله‌هاست
        </Badge>
        <h1 className="font-display text-4xl font-bold leading-[1.05] tracking-tighter">
          شهر مال کسیه
          <br />
          که نگهش داره.
        </h1>
        <p className="max-w-[36ch] text-sm leading-relaxed text-text-muted">
          تو پنگو، رئیس یه خانواده‌ی پنگوئنی تو یه شهر مافیایی هستی. روزها مخفیگاهت رو می‌سازی، نیرو
          می‌گیری و با بقیه معامله می‌کنی. نصفه‌شب، محله‌ها با هم می‌جنگن و محله‌ی برنده پول وسط رو می‌بره.
        </p>
        <div className="grid grid-cols-5 gap-3">
          <div className="col-span-3">
            <PenguinRenderer layers={mockLayers} />
          </div>
          <div className="col-span-2 flex flex-col justify-end gap-2 pb-2">
            <p className="font-display text-lg font-semibold leading-tight tracking-tight">
              هر شب
              <br />
              یه جنگ.
            </p>
            <p className="text-xs leading-relaxed text-text-muted">
              ساعت ۲۳:۵۵ همه چی قفل می‌شه. اگه جا موندی، فردا شب دوباره.
            </p>
          </div>
        </div>
      </section>

      {/* Capacity / admission */}
      <section className="flex flex-col gap-4">
        {capacity && capacity.maxActivePlayers > 0 && (
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
                ظرفیت فصل اول
              </span>
              <span className="font-display text-sm font-semibold tabular-nums">
                {num(capacity.activeCount)}{" "}
                <span className="text-text-muted">از {num(capacity.maxActivePlayers)} جا</span>
              </span>
            </div>
            <Progress
              value={(capacity.activeCount / capacity.maxActivePlayers) * 100}
            />
            {capacity.capacityFull && (
              <p className="text-xs text-cash-coin">
                جا پر شده. تازه‌واردها می‌رن تو صف انتظار.
              </p>
            )}
          </Card>
        )}

        {authed && position ? (
          <Card className="flex flex-col gap-2 p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
                وضعیت ورودت
              </span>
              <Badge
                variant={
                  position.status === "INVITED"
                    ? "success"
                    : position.status === "ACTIVE"
                      ? "ice"
                      : "default"
                }
              >
                {admissionName[position.status]}
              </Badge>
            </div>
            {position.status === "WAITLISTED" && position.waitlistPosition !== null && (
              <p className="flex items-center gap-2 text-sm text-text-muted">
                <Clock className="size-4" />
                نفر <span className="font-display font-semibold tabular-nums text-text-primary">{num(position.waitlistPosition)}</span> تو صفی
              </p>
            )}
            {position.status === "INVITED" && (
              <>
                <p className="text-sm text-text-muted">
                  دعوت‌نامه‌ت رسیده! تا دیر نشده فعالش کن.
                </p>
                <Button asChild size="lg" className="mt-2">
                  <Link href="/activate">
                    فعالش کن <ArrowRight />
                  </Link>
                </Button>
              </>
            )}
            {position.status === "ACTIVE" && (
              <Button asChild size="lg" className="mt-2">
                <Link href="/home">
                  بریم تو بازی <ArrowRight />
                </Link>
              </Button>
            )}
            {position.status === "WAITLISTED" && (
              <Button asChild variant="secondary" className="mt-2">
                <Link href="/home">ببین چی شد</Link>
              </Button>
            )}
          </Card>
        ) : (
          <Button asChild size="lg">
            <Link href="/dev-login">
              بیا تو بازی <ArrowRight />
            </Link>
          </Button>
        )}
      </section>
    </main>
  );
}
