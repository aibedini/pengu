"use client";

import * as React from "react";
import { SendHorizontal } from "lucide-react";

import type { ChatLook, ChatMessage } from "@/lib/types";
import { titleText } from "@/lib/fa";
import { nameClass } from "@/lib/style";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const MAX_MESSAGE = 500;

/** Chat lines, oldest first, with the sender shown when showSender is set. */
export function ChatLog({ messages, showSender = false, looks }: { messages: ChatMessage[]; showSender?: boolean; looks?: Record<string, ChatLook> }) {
  const end = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      {messages.map((m) => (
        <div key={m.id} className={cn("flex max-w-[85%] flex-col gap-0.5", m.mine ? "self-end items-end" : "self-start")}>
          {showSender && !m.mine && (
            <span className="flex items-center gap-1 px-1 text-[10px] font-medium">
              <bdi className={cn("text-ice", nameClass(looks?.[m.from]?.nameColor))}>{m.from}</bdi>
              {looks?.[m.from]?.title && (
                <span className="rounded-full border border-gold/60 px-1.5 text-[9px] text-gold">{titleText.short[looks[m.from].title!.kind]}</span>
              )}
            </span>
          )}
          <p
            className={cn(
              "whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm",
              m.mine ? "bg-ice text-on-ice" : "border border-border bg-surface-elevated"
            )}
          >
            {m.body}
          </p>
          <time className="px-1 text-[10px] tabular-nums text-text-muted" dateTime={m.createdAt}>
            {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </time>
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}

/** Message box: Enter sends, the button stays disabled while empty or sending. */
export function ChatComposer({
  onSend,
  placeholder = "یه چیزی بنویس…",
}: {
  onSend: (body: string) => Promise<boolean>;
  placeholder?: string;
}) {
  const [body, setBody] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const trimmed = body.trim();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!trimmed || sending) return;
    setSending(true);
    const ok = await onSend(trimmed);
    setSending(false);
    if (ok) setBody("");
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <Input
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={MAX_MESSAGE}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      <Button type="submit" size="icon" disabled={!trimmed || sending} aria-label="بفرست">
        <SendHorizontal />
      </Button>
    </form>
  );
}
