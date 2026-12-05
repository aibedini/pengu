"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bell, MessageCircle, Users } from "lucide-react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LoadingState } from "@/components/game/loading-state";
import { AlertsTab, FamilyTab, InboxTab, messagesBase } from "@/components/game/messages-parts";

type Tab = "inbox" | "family" | "alerts";

function MessagesHub() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const raw = params.get("tab");
  const tab: Tab = raw === "family" || raw === "alerts" ? raw : "inbox";

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold tracking-tighter">پیام‌ها</h1>
      </header>
      <Tabs value={tab} onValueChange={(v) => router.replace(`${messagesBase(pathname)}?tab=${v}`, { scroll: false })}>
        <TabsList className="w-full">
          <TabsTrigger value="inbox" className="flex-1">
            <MessageCircle className="size-3.5" /> پیام‌ها
          </TabsTrigger>
          <TabsTrigger value="family" className="flex-1">
            <Users className="size-3.5" /> گپ محله
          </TabsTrigger>
          <TabsTrigger value="alerts" className="flex-1">
            <Bell className="size-3.5" /> خبرها
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "inbox" && <InboxTab />}
      {tab === "family" && <FamilyTab />}
      {tab === "alerts" && <AlertsTab />}
    </main>
  );
}

export default function MessagesPage() {
  return (
    <React.Suspense
      fallback={
        <main className="flex flex-1 flex-col gap-4 px-4 py-6">
          <LoadingState rows={4} />
        </main>
      }
    >
      <MessagesHub />
    </React.Suspense>
  );
}
