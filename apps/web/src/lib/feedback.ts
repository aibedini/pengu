"use client";

import * as React from "react";

// Sound and vibration for game moments («صدا و لرزش»). Sounds are made on
// the fly with the Web Audio API (no files to download), stay short and
// quiet, and both can be turned off in the profile. Nothing plays before
// the player touches the page, as browsers require.

export type FeedbackKind = "tap" | "success" | "coin" | "hit" | "fail" | "open" | "legend";

const SOUND_KEY = "pengu.sound";
const HAPTIC_KEY = "pengu.haptics";

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** One short tone: frequency glide, length in seconds, waveform. */
function tone(ac: AudioContext, at: number, from: number, to: number, len: number, type: OscillatorType = "sine", vol = 0.08) {
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, ac.currentTime + at);
  o.frequency.exponentialRampToValueAtTime(to, ac.currentTime + at + len);
  g.gain.setValueAtTime(0.0001, ac.currentTime + at);
  g.gain.exponentialRampToValueAtTime(vol, ac.currentTime + at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + at + len);
  o.connect(g).connect(ac.destination);
  o.start(ac.currentTime + at);
  o.stop(ac.currentTime + at + len + 0.02);
}

const sounds: Record<FeedbackKind, (ac: AudioContext) => void> = {
  tap: (ac) => tone(ac, 0, 660, 520, 0.05, "triangle", 0.04),
  success: (ac) => {
    tone(ac, 0, 523, 523, 0.1, "triangle");
    tone(ac, 0.09, 784, 784, 0.16, "triangle");
  },
  coin: (ac) => {
    tone(ac, 0, 988, 988, 0.06, "square", 0.04);
    tone(ac, 0.06, 1319, 1319, 0.14, "square", 0.04);
  },
  hit: (ac) => tone(ac, 0, 180, 60, 0.18, "sawtooth", 0.07),
  fail: (ac) => tone(ac, 0, 330, 165, 0.3, "triangle", 0.06),
  open: (ac) => {
    tone(ac, 0, 392, 392, 0.08, "triangle");
    tone(ac, 0.08, 523, 523, 0.08, "triangle");
    tone(ac, 0.16, 659, 659, 0.16, "triangle");
  },
  legend: (ac) => {
    [523, 659, 784, 1047].forEach((f, i) => tone(ac, i * 0.09, f, f, 0.22, "triangle", 0.07));
  },
};

const buzz: Record<FeedbackKind, number | number[]> = {
  tap: 10,
  success: 40,
  coin: [20, 40, 20],
  hit: 70,
  fail: [60, 40, 60],
  open: 50,
  legend: [80, 60, 160],
};

function enabled(key: string) {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(key) !== "0";
}

/** Plays the sound and vibration of a game moment, if the player allows them. */
export function feedback(kind: FeedbackKind) {
  try {
    if (enabled(SOUND_KEY)) {
      const ac = audio();
      if (ac) sounds[kind](ac);
    }
    if (enabled(HAPTIC_KEY) && typeof navigator !== "undefined") navigator.vibrate?.(buzz[kind]);
  } catch {
    // Sound is a nicety; never break the action for it.
  }
}

function usePref(key: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = React.useState(true);
  React.useEffect(() => {
    const id = requestAnimationFrame(() => setOn(localStorage.getItem(key) !== "0"));
    return () => cancelAnimationFrame(id);
  }, [key]);
  const set = React.useCallback(
    (v: boolean) => {
      localStorage.setItem(key, v ? "1" : "0");
      setOn(v);
    },
    [key]
  );
  return [on, set];
}

/** The sound setting, stored on this device (on by default). */
export const useSoundPref = () => usePref(SOUND_KEY);
/** The vibration setting, stored on this device (on by default). */
export const useHapticsPref = () => usePref(HAPTIC_KEY);
