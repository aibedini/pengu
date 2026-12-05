"use client";

import { useId, useState } from "react";

import { GameButton } from "@/components/game/game-button";
import { cn } from "@/lib/utils";

const presets = [
  { label: "Gold", value: "#f5b301" },
  { label: "Blue", value: "#1e9ae6" },
  { label: "Green", value: "#3fae4c" },
  { label: "Purple", value: "#8a3fd6" },
  { label: "Red", value: "#d61f26" },
] as const;

function hexToRgba(hex: string, opacity: number) {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255} ${(value >> 8) & 255} ${value & 255} / ${opacity}%)`;
}

interface ToggleProps {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}

function Toggle({ checked, label, onChange }: ToggleProps) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-xs font-medium text-text-primary">
      <span>{label}</span>
      <span
        className={cn(
          "relative h-6 w-11 shrink-0 border-2 transition-colors",
          checked ? "border-cash-coin bg-cash-coin/25" : "border-border bg-white/10",
        )}
      >
        <input
          checked={checked}
          className="peer sr-only"
          onChange={(event) => onChange(event.target.checked)}
          type="checkbox"
        />
        <span
          className={cn(
            "absolute top-0.5 size-4 bg-text-muted transition-transform peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ice",
            checked && "translate-x-5 bg-cash-coin",
          )}
        />
      </span>
    </label>
  );
}

interface RangeControlProps {
  label: string;
  max: number;
  min?: number;
  onChange: (value: number) => void;
  value: number;
}

function RangeControl({ label, max, min = 0, onChange, value }: RangeControlProps) {
  return (
    <label className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 text-xs font-medium text-text-primary">
      <span>{label}</span>
      <output className="min-w-7 text-right font-mono text-text-muted">{value}</output>
      <input
        className="col-span-2 w-full accent-cash-coin"
        max={max}
        min={min}
        onChange={(event) => onChange(Number(event.target.value))}
        type="range"
        value={value}
      />
    </label>
  );
}

export function GameButtonDemo() {
  const bodyColorId = useId();
  const textColorId = useId();
  const shadowColorId = useId();
  const strokeColorId = useId();
  const [color, setColor] = useState("#f5b301");
  const [gloss, setGloss] = useState(true);
  const [width, setWidth] = useState(360);
  const [textColor, setTextColor] = useState("#4a0000");
  const [shadowEnabled, setShadowEnabled] = useState(true);
  const [shadowColor, setShadowColor] = useState("#000000");
  const [shadowOpacity, setShadowOpacity] = useState(30);
  const [shadowY, setShadowY] = useState(2);
  const [shadowBlur, setShadowBlur] = useState(5);
  const [strokeEnabled, setStrokeEnabled] = useState(false);
  const [strokeColor, setStrokeColor] = useState("#12305e");
  const [strokeWidth, setStrokeWidth] = useState(2);
  const textShadow = shadowEnabled
    ? `0 ${shadowY}px ${shadowBlur}px ${hexToRgba(shadowColor, shadowOpacity)}`
    : false;

  return (
    <div className="overflow-hidden border border-border bg-[#0b1329] font-sans">
      <div className="flex min-h-52 items-center justify-center overflow-hidden px-3 py-9 sm:px-5">
        <GameButton
          aria-label="Preview game button"
          color={color}
          gloss={gloss}
          size="large"
          style={{ width: `min(${width}px, 100%)` }}
          textColor={textColor}
          textShadow={textShadow}
          textStroke={strokeEnabled ? strokeColor : false}
          textStrokeWidth={strokeWidth}
        >
          ENTER THE UNDERWORLD
        </GameButton>
      </div>

      <div className="flex flex-col gap-6 border-t border-white/10 px-4 py-6 sm:px-6">
        <fieldset>
          <legend className="sr-only">Color presets</legend>
          <div className="flex flex-wrap justify-center gap-3">
            {presets.map((preset) => (
              <button
                aria-label={`${preset.label} button`}
                aria-pressed={color.toLowerCase() === preset.value}
                className={cn(
                  "size-10 rounded-full border-[3px] border-white/25 shadow-[0_4px_10px_rgb(0_0_0/40%),inset_0_3px_4px_rgb(255_255_255/45%),inset_0_-4px_6px_rgb(0_0_0/35%)] transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ice",
                  color.toLowerCase() === preset.value && "scale-110 border-white",
                )}
                key={preset.label}
                onClick={() => setColor(preset.value)}
                style={{
                  background: `radial-gradient(circle at 35% 30%, rgb(255 255 255 / 65%), transparent 45%), ${preset.value}`,
                }}
                title={preset.label}
                type="button"
              />
            ))}
          </div>
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <label className="flex items-center justify-between gap-3 text-xs font-medium text-text-primary" htmlFor={bodyColorId}>
            Body color
            <input
              className="h-9 w-12 cursor-pointer border-2 border-white/25 bg-transparent p-0.5"
              id={bodyColorId}
              onChange={(event) => setColor(event.target.value)}
              type="color"
              value={color}
            />
          </label>
          <Toggle checked={gloss} label="Preserve white gloss" onChange={setGloss} />
          <label className="flex flex-col gap-2 text-xs font-medium text-text-primary sm:col-span-2">
            <span className="flex justify-between gap-3">
              Width
              <output className="font-mono text-text-muted">{width}px</output>
            </span>
            <input
              className="w-full accent-cash-coin"
              max="560"
              min="180"
              onChange={(event) => setWidth(Number(event.target.value))}
              type="range"
              value={width}
            />
          </label>
        </div>

        <fieldset className="grid gap-5 border border-white/15 bg-white/[0.04] p-4 sm:grid-cols-2">
          <legend className="px-2 text-xs font-semibold text-text-primary">Button text style</legend>

          <label className="flex items-center justify-between gap-3 text-xs font-medium text-text-primary" htmlFor={textColorId}>
            Text color
            <input
              className="h-8 w-11 cursor-pointer border-2 border-white/25 bg-transparent p-0.5"
              id={textColorId}
              onChange={(event) => setTextColor(event.target.value)}
              type="color"
              value={textColor}
            />
          </label>
          <Toggle checked={shadowEnabled} label="Text shadow" onChange={setShadowEnabled} />

          <label className="flex items-center justify-between gap-3 text-xs font-medium text-text-primary" htmlFor={shadowColorId}>
            Shadow color
            <input
              className="h-8 w-11 cursor-pointer border-2 border-white/25 bg-transparent p-0.5 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!shadowEnabled}
              id={shadowColorId}
              onChange={(event) => setShadowColor(event.target.value)}
              type="color"
              value={shadowColor}
            />
          </label>
          <RangeControl label="Shadow opacity" max={100} onChange={setShadowOpacity} value={shadowOpacity} />
          <RangeControl label="Shadow Y offset" max={8} onChange={setShadowY} value={shadowY} />
          <RangeControl label="Shadow blur" max={14} onChange={setShadowBlur} value={shadowBlur} />

          <Toggle checked={strokeEnabled} label="Text stroke" onChange={setStrokeEnabled} />
          <label className="flex items-center justify-between gap-3 text-xs font-medium text-text-primary" htmlFor={strokeColorId}>
            Stroke color
            <input
              className="h-8 w-11 cursor-pointer border-2 border-white/25 bg-transparent p-0.5 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!strokeEnabled}
              id={strokeColorId}
              onChange={(event) => setStrokeColor(event.target.value)}
              type="color"
              value={strokeColor}
            />
          </label>
          <div className="sm:col-span-2">
            <RangeControl label="Stroke width" max={4} min={1} onChange={setStrokeWidth} value={strokeWidth} />
          </div>
        </fieldset>

        <p className="text-center text-xs leading-6 text-text-muted">
          The painted edge and highlights come from the original local atlas. Width uses true 9-slice scaling, so the end caps stay intact.
        </p>
      </div>
    </div>
  );
}
