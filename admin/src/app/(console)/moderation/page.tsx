"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { getMessages, removeMessage, type Channel } from "@/lib/game-api";
import { channelName, dateTime, districtName } from "@/lib/fa";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { PermissionGate } from "@/components/permission-gate";
import { ReasonDialog } from "@/components/reason-dialog";
import { SanctionDialog } from "@/components/sanction-dialog";
import { Empty, ErrorBox, Explain, Loading, useAsync } from "@/components/async";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

const CHANNELS: { value: "all" | Channel; label: string }[] = [
  { value: "all", label: "همه" },
  { value: "dm", label: "خصوصی" },
  { value: "district", label: "محله" },
  { value: "family", label: "باند" },
];

function Moderation() {
  const params = useSearchParams();
  const { can } = useSession();
  const [channel, setChannel] = useState<"all" | Channel>((params.get("channel") as Channel) || "all");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [user, setUser] = useState(params.get("user") ?? "");
  const [filter, setFilter] = useState({ q, user });
  const list = useAsync(() => getMessages({ channel, q: filter.q, user: filter.user }), [channel, filter]);

  return (
    <div>
      <PageHeader title="چت‌ها" description="پیام‌های خصوصی، چت محله‌ها و چت باندها؛ تازه‌ترین بالا." />
      <Explain>
        این‌جا برای رسیدگی به گزارش و تخلف است. پیام بد را پاک کنید و اگر فرستنده تکرار کرده، ساکتش کنید. پیام‌های خصوصی را بی‌دلیل نخوانید.
      </Explain>
      <form
        data-tour="moderation-filters"
        className="mb-4 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setFilter({ q: q.trim(), user: user.trim() });
        }}
      >
        <div className="flex rounded-md border p-0.5">
          {CHANNELS.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => setChannel(c.value)}
              className={`rounded px-3 py-1 text-sm ${channel === c.value ? "bg-muted font-medium" : "text-muted-foreground"}`}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="یک کلمه در متن پیام…" className="w-64 ps-8" />
        </div>
        <Input value={user} onChange={(e) => setUser(e.target.value)} placeholder="اسم بازیکن (فرستنده یا گیرنده)" className="w-56" />
        <Button type="submit" size="sm">بگرد</Button>
      </form>

      {list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : null}
      <div data-tour="moderation-list" className="space-y-2">
        {!list.data ? (
          <Loading />
        ) : !list.data.length ? (
          <Empty>پیامی با این مشخصات نیست.</Empty>
        ) : (
          list.data.map((m) => (
            <div key={`${m.channel}-${m.id}`} className="flex items-start justify-between gap-3 rounded-md border p-3">
              <div className="min-w-0">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="outline" className="text-[10px]">{channelName[m.channel]}</Badge>
                  {m.senderId ? (
                    <Link href={`/players/${m.senderId}`} className="font-medium text-foreground hover:underline">
                      {m.sender}
                    </Link>
                  ) : (
                    <span>بازیکن پاک‌شده</span>
                  )}
                  <span>←</span>
                  <span>{m.channel === "district" ? districtName(m.to) : m.to}</span>
                  <span>· {dateTime(m.createdAt)}</span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                {can("moderation.act") ? (
                  <ReasonDialog
                    trigger={<Button size="xs" variant="outline">پاک کن</Button>}
                    title="پاک کردن پیام"
                    description={`«${m.body.slice(0, 120)}»`}
                    consequence="پیام برای همه پاک می‌شود. متنش فقط در کارنامه‌ی مدیرها می‌ماند تا اگر شکایتی شد معلوم باشد چه بوده."
                    confirmLabel="پاک کن"
                    destructive
                    onConfirm={async (p) => {
                      await removeMessage(m.channel, m.id, p);
                      toast.success("پیام پاک شد");
                      list.reload();
                    }}
                  />
                ) : null}
                {m.senderId && m.sender && can("sanctions.mute") ? (
                  <SanctionDialog userId={m.senderId} username={m.sender} trigger={<Button size="xs" variant="destructive">سکوت بده</Button>} />
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export default function ModerationPage() {
  return (
    <PermissionGate permission="moderation.view">
      <Suspense fallback={<Loading />}>
        <Moderation />
      </Suspense>
    </PermissionGate>
  );
}
