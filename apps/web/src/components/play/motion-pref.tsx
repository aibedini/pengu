"use client";

import * as React from "react";

const KEY = "pengu.reduceMotion";

function apply(on: boolean) {
  document.documentElement.classList.toggle("reduce-motion", on);
}

/** Reads the saved "less motion" choice once per load and applies it. */
export function MotionPrefSync() {
  React.useEffect(() => {
    apply(localStorage.getItem(KEY) === "1");
  }, []);
  return null;
}

/** The "less motion" setting, stored on this device. */
export function useReduceMotion(): [boolean, (on: boolean) => void] {
  const [on, setOn] = React.useState(false);
  React.useEffect(() => {
    const id = requestAnimationFrame(() => setOn(localStorage.getItem(KEY) === "1"));
    return () => cancelAnimationFrame(id);
  }, []);
  const set = React.useCallback((v: boolean) => {
    localStorage.setItem(KEY, v ? "1" : "0");
    apply(v);
    setOn(v);
  }, []);
  return [on, set];
}
