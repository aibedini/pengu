"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { ApiError, getHideout, getHome, getMe, getProgress, getUnread } from "@/lib/api";
import type { Hideout, HomeResponse, MeResponse, ProgressResponse, UnreadCounts } from "@/lib/types";

/** What the /play shell shows on every screen: who you are, what you hold, what's unread. */
export interface ShellData {
  me: MeResponse | null;
  home: HomeResponse | null;
  hideout: Hideout | null;
  progress: ProgressResponse | null;
  unread: UnreadCounts | null;
  /** First load still running. */
  loading: boolean;
  /** "signedOut" on 401, "failed" on anything else, null when fine. */
  error: "signedOut" | "failed" | null;
  online: boolean;
  /** Client-clock ms of tonight's fight (from the server countdown), null until known. */
  fightAt: number | null;
  /** Pages call this after a change that moves balances or XP. */
  refresh: () => void;
}

const ShellContext = React.createContext<ShellData | null>(null);

const POLL_MS = 30_000;

export function useShell(): ShellData {
  const ctx = React.useContext(ShellContext);
  if (!ctx) throw new Error("useShell outside PlayShellProvider");
  return ctx;
}

function useOnline() {
  return React.useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true
  );
}

export function PlayShellProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const online = useOnline();
  const [state, setState] = React.useState<Omit<ShellData, "online" | "refresh">>({
    fightAt: null,
    me: null,
    home: null,
    hideout: null,
    progress: null,
    unread: null,
    loading: true,
    error: null,
  });
  const [tick, setTick] = React.useState(0);
  const refresh = React.useCallback(() => setTick((t) => t + 1), []);

  React.useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const me = await getMe();
        // The rest can fail on their own (e.g. no hideout yet) without hiding the HUD.
        const [home, hideout, progress, unread] = await Promise.allSettled([
          getHome(),
          getHideout(),
          getProgress(),
          getUnread(),
        ]);
        if (!alive) return;
        setState({
          me,
          home: home.status === "fulfilled" ? home.value : null,
          hideout: hideout.status === "fulfilled" ? hideout.value : null,
          progress: progress.status === "fulfilled" ? progress.value : null,
          unread: unread.status === "fulfilled" ? unread.value : null,
          fightAt: home.status === "fulfilled" ? Date.now() + home.value.fightCountdownSeconds * 1000 : null,
          loading: false,
          error: null,
        });
      } catch (e) {
        if (!alive) return;
        const signedOut = e instanceof ApiError && e.status === 401;
        // Keep the last numbers on a network blip; only a sign-out clears them.
        setState((s) => ({ ...s, loading: false, error: signedOut ? "signedOut" : "failed" }));
      }
    };
    const frame = requestAnimationFrame(load);
    const id = setInterval(load, POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pathname, tick]);

  const value = React.useMemo(() => ({ ...state, online, refresh }), [state, online, refresh]);
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}
