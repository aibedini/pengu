"use client";

import * as React from "react";
import { BellRing, Check, ExternalLink, Send } from "lucide-react";
import { toast } from "sonner";

import { ApiError, deletePushSubscription, getNotify, linkNotify, putNotify, savePushSubscription, unlinkNotify } from "@/lib/api";
import type { NotifyChannel, NotifySettings } from "@/lib/types";
import { notifyText as t } from "@/lib/fa";
import { Button } from "@/components/ui/button";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** Link a Telegram or Bale chat, turn on browser push, quiet hours and mute. */
export function NotifySettingsCard() {
  const [s, setS] = React.useState<NotifySettings | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<{ channel: NotifyChannel; url: string } | null>(null);
  const [pushOn, setPushOn] = React.useState(false);

  React.useEffect(() => {
    getNotify().then(setS, () => setS(null));
    if (pushSupported()) {
      navigator.serviceWorker.getRegistration("/sw.js").then(async (reg) => {
        setPushOn(Boolean(await reg?.pushManager.getSubscription()));
      });
    }
  }, []);

  if (!s) return null;
  const channels = (Object.keys(s.channels) as NotifyChannel[]).filter((c) => s.channels[c].available);
  if (channels.length === 0 && !s.push.available) return null;

  const connect = async (channel: NotifyChannel) => {
    setBusy(channel);
    try {
      const r = await linkNotify(channel);
      setPending({ channel, url: r.url });
      window.open(r.url, "_blank", "noopener");
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(null);
    }
  };
  const check = async () => {
    if (!pending) return;
    const next = await getNotify().catch(() => null);
    if (next) setS(next);
    if (next?.channels[pending.channel].linked) {
      toast.success(t.linkedToast(t.channels[pending.channel]));
      setPending(null);
    } else toast(t.notYet);
  };
  const disconnect = async (channel: NotifyChannel) => {
    setBusy(channel);
    try {
      await unlinkNotify(channel);
      setS(await getNotify());
      toast.success(t.unlinkedToast(t.channels[channel]));
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(null);
    }
  };
  const togglePush = async () => {
    if (!pushSupported()) return toast.error(t.pushUnsupported);
    setBusy("push");
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        await deletePushSubscription(existing.endpoint).catch(() => undefined);
        await existing.unsubscribe();
        setPushOn(false);
        toast.success(t.pushOffToast);
      } else {
        if ((await Notification.requestPermission()) !== "granted") {
          toast.error(t.pushDenied);
          return;
        }
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(s.push.publicKey) });
        await savePushSubscription(sub.toJSON());
        setPushOn(true);
        toast.success(t.pushOnToast);
      }
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(null);
    }
  };
  const setPrefs = async (muted: boolean, quiet: boolean) => {
    setS({ ...s, muted, quiet });
    try {
      setS(await putNotify(muted, quiet));
    } catch (e) {
      toast.error(msg(e));
    }
  };

  return (
    <section aria-labelledby="notify-title" className="flex flex-col gap-3 rounded-2xl border border-ice/30 bg-surface p-4">
      <div>
        <h2 id="notify-title" className="flex items-center gap-2 font-bold"><BellRing className="size-5 text-ice" aria-hidden /> {t.title}</h2>
        <p className="mt-1 text-xs leading-relaxed text-text-muted">{t.sub}</p>
      </div>
      <ul className="flex flex-col gap-2">
        {channels.map((c) => {
          const ch = s.channels[c];
          return (
            <li key={c} className="flex flex-col gap-2 rounded-xl border border-border bg-background/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <Send className="size-4 text-ice" aria-hidden /> {t.channels[c]}
                  {ch.linked && <span className="flex items-center gap-1 rounded bg-success/15 px-1.5 text-[11px] text-success"><Check className="size-3" aria-hidden />{t.connected}</span>}
                </span>
                {ch.linked ? (
                  <Button size="sm" variant="secondary" className="min-h-11" disabled={busy !== null} onClick={() => disconnect(c)}>{t.disconnect}</Button>
                ) : (
                  <Button size="sm" variant="gold" className="min-h-11" disabled={busy !== null} onClick={() => connect(c)}>{t.connect}</Button>
                )}
              </div>
              {pending?.channel === c && !ch.linked && (
                <div className="flex flex-col gap-2 text-xs text-text-muted" role="status">
                  <p>{t.openBot(ch.botName)}</p>
                  <a href={pending.url} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-1 text-ice underline">
                    <ExternalLink className="size-4" aria-hidden /> <bdi dir="ltr">@{ch.botName}</bdi>
                  </a>
                  <Button size="sm" variant="secondary" className="min-h-11" onClick={check}>{t.check}</Button>
                </div>
              )}
            </li>
          );
        })}
        {s.push.available && (
          <li className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/40 p-3">
            <span className="text-sm font-semibold">
              {t.push}
              {pushOn && <span className="block text-[11px] font-normal text-success">{t.pushOnNow}</span>}
            </span>
            <Button size="sm" variant={pushOn ? "secondary" : "gold"} className="min-h-11" disabled={busy !== null} onClick={togglePush}>
              {pushOn ? t.pushOff : t.pushOn}
            </Button>
          </li>
        )}
      </ul>
      <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
        <span>
          {t.quiet}
          <span className="block text-[11px] text-text-muted">{t.quietNote}</span>
        </span>
        <input type="checkbox" className="size-5 accent-[var(--color-ice)]" checked={s.quiet} onChange={(e) => setPrefs(s.muted, e.target.checked)} />
      </label>
      <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
        <span>{t.muted}</span>
        <input type="checkbox" className="size-5 accent-[var(--color-ice)]" checked={s.muted} onChange={(e) => setPrefs(e.target.checked, s.quiet)} />
      </label>
    </section>
  );
}
