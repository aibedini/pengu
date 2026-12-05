import type { FightDetail, FightVerification, LocalReplay } from "@/lib/types";

declare global {
  interface Window {
    Go?: new () => { importObject: WebAssembly.Imports; run(instance: WebAssembly.Instance): Promise<void> };
    penguVerify?: (req: string) => string;
    penguEngineReady?: boolean;
  }
}

let loading: Promise<void> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error("engine script"));
    document.head.appendChild(el);
  });
}

/** Loads the fight engine (Go compiled to WebAssembly) once per page. */
export function loadEngine(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    if (!window.Go) await loadScript("/verify/wasm_exec.js");
    const go = new window.Go!();
    const res = await fetch("/verify/fight.wasm");
    if (!res.ok) throw new Error("engine download");
    const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), go.importObject);
    void go.run(instance);
    for (let i = 0; i < 50 && !window.penguEngineReady; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    if (!window.penguVerify) throw new Error("engine start");
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

export function replayLocally(v: FightVerification): LocalReplay {
  return JSON.parse(window.penguVerify!(JSON.stringify(v))) as LocalReplay;
}

const swap: Record<string, string> = { PLAYER: "OPPONENT", OPPONENT: "PLAYER" };
const flip: Record<string, string> = { WIN: "LOSS", LOSS: "WIN", DRAW: "DRAW" };

/**
 * Compares the browser's replay with what the server showed. The server
 * shows the fight from the viewer's side, so an OPPONENT viewer's events
 * have their actors swapped and the result flipped.
 */
export function sameFight(local: LocalReplay, server: FightDetail, side: FightVerification["mySide"]): boolean {
  const mine = side === "OPPONENT";
  const result = mine ? flip[local.result] : local.result;
  if (result !== server.summary.result || local.events.length !== server.events.length) return false;
  return local.events.every((e, i) => {
    const s = server.events[i];
    const actor = mine ? (swap[e.actor] ?? e.actor) : e.actor;
    return s.type === e.type && s.actor === actor;
  });
}
