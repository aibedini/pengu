"use client";

import * as React from "react";
import { Share2 } from "lucide-react";
import { toast } from "sonner";

import { ApiError, createShare } from "@/lib/api";
import type { ShareKind } from "@/lib/types";
import { shareText as t } from "@/lib/fa";
import { Button } from "@/components/ui/button";

/** Makes a public result card on the server, then opens the phone's share sheet (or copies the link). */
export function ShareButton({ kind, id = "", label = t.share, className }: { kind: ShareKind; id?: string; label?: string; className?: string }) {
  const [busy, setBusy] = React.useState(false);
  const share = async () => {
    setBusy(true);
    try {
      const { path } = await createShare(kind, id);
      const url = `${window.location.origin}${path}`;
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title: t.shareTitle, url });
          return;
        } catch {
          // closed the sheet or not allowed: fall back to copying
        }
      }
      await navigator.clipboard.writeText(url);
      toast.success(t.copied);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button type="button" variant="secondary" className={className ?? "min-h-11"} disabled={busy} onClick={share}>
      <Share2 aria-hidden /> {label}
    </Button>
  );
}
