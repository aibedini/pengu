"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Ban, MessageCircle } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getThread, sendMessage, setBlocked } from "@/lib/api";
import type { ChatMessage } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChatComposer, ChatLog } from "@/components/game/chat-log";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";

const POLL_MS = 5000;

export default function ThreadPage({ params }: { params: Promise<{ username: string }> }) {
  const { username: raw } = React.use(params);
  const username = decodeURIComponent(raw);
  const router = useRouter();
  const [messages, setMessages] = React.useState<ChatMessage[] | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [blocked, setBlockedState] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const res = await getThread(username);
      setMessages(res.messages);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK", "Could not load messages."));
    }
  }, [username, router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => load());
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(id);
    };
  }, [load]);

  async function send(body: string) {
    try {
      const m = await sendMessage(username, body);
      setMessages((prev) => [...(prev ?? []), m]);
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Message not sent");
      return false;
    }
  }

  async function toggleBlock() {
    try {
      await setBlocked(username, !blocked);
      setBlockedState(!blocked);
      toast.success(blocked ? `${username} unblocked` : `${username} blocked`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not update block");
    }
  }

  if (error && !messages) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={load} />
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon-sm" aria-label="Back to messages">
          <Link href="/messages">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="min-w-0 flex-1 truncate font-display text-2xl font-bold tracking-tighter">{username}</h1>
        <Button variant="ghost" size="sm" onClick={toggleBlock}>
          <Ban /> {blocked ? "Unblock" : "Block"}
        </Button>
      </header>

      {messages === null ? (
        <LoadingState rows={3} />
      ) : messages.length === 0 ? (
        <EmptyState icon={MessageCircle} title="No messages yet" description={`Say something to ${username}.`} />
      ) : (
        <Card className="p-3">
          <ChatLog messages={messages} />
        </Card>
      )}

      <div className="sticky bottom-24 bg-background/80 py-2 backdrop-blur">
        <ChatComposer onSend={send} placeholder={`Message ${username}`} />
      </div>
    </main>
  );
}
