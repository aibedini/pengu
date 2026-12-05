"use client";

import * as React from "react";
import { Ban, MessageCircle } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getThread, sendMessage, setBlocked } from "@/lib/api";
import type { ChatMessage } from "@/lib/types";
import { socialText as t } from "@/lib/fa";
import { Button } from "@/components/ui/button";
import { ChatComposer, ChatLog } from "@/components/game/chat-log";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const POLL_MS = 5000;

/** Handoff 23: one private conversation, with block/unblock. */
export default function PlayThread({ params }: { params: Promise<{ username: string }> }) {
  const { username: raw } = React.use(params);
  const username = decodeURIComponent(raw);
  const { refresh } = useShell();
  const [messages, setMessages] = React.useState<ChatMessage[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [blocked, setBlockedState] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      setMessages((await getThread(username)).messages);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [username]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void load().then(refresh);
    });
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(id);
    };
  }, [load, refresh]);

  async function send(body: string) {
    try {
      const m = await sendMessage(username, body);
      setMessages((prev) => [...(prev ?? []), m]);
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.sendFailed);
      return false;
    }
  }

  async function toggleBlock() {
    setBusy(true);
    try {
      await setBlocked(username, !blocked);
      setBlockedState(!blocked);
      toast.success(blocked ? t.unblockedToast(username) : t.blockedToast(username));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4 px-4 py-4">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <BackHeader href="/play/messages" back={t.back} title={username} />
        </div>
        <Button variant={blocked ? "secondary" : "ghost"} className="h-11" disabled={busy} onClick={toggleBlock}>
          <Ban /> {blocked ? t.unblock : t.block}
        </Button>
      </div>

      {blocked && <p className="rounded-xl border border-combat/40 bg-combat/10 p-3 text-sm">{t.blockedNote(username)}</p>}

      {failed && !messages ? (
        <ErrorState onRetry={() => void load()} />
      ) : messages === null ? (
        <LoadingState rows={3} />
      ) : messages.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-8 text-center">
          <MessageCircle className="size-8 text-text-muted" aria-hidden />
          <p className="font-semibold">{t.emptyThread}</p>
          <p className="text-sm text-text-muted">{t.emptyThreadSub(username)}</p>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-surface p-3">
          <ChatLog messages={messages} />
        </div>
      )}

      {!blocked && (
        <div className="sticky bottom-24 rounded-xl bg-background/90 py-2 backdrop-blur lg:bottom-4">
          <ChatComposer onSend={send} placeholder={t.to(username)} />
        </div>
      )}
    </div>
  );
}
