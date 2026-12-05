"use client";

import { useEffect, useRef, useState } from "react";
import type { ButtonHTMLAttributes, CSSProperties } from "react";

import { cn } from "@/lib/utils";

import styles from "./game-button.module.css";

const ATLAS_URL = "/assets/game/button-atlas-qwen.png";
const ATLAS_SIZE = 1024;
const SOURCE = { x: 54, y: 70, width: 569, height: 213 } as const;
const SOURCE_CAP = Math.round(SOURCE.height * 0.28);
const VARIANT_CACHE_LIMIT = 32;

let masterPromise: Promise<HTMLCanvasElement> | undefined;
const variantCache = new Map<string, HTMLCanvasElement>();

export type GameButtonSize = "compact" | "default" | "large";

export interface GameButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Any browser-valid CSS color used to tint the painted button body. */
  color?: string;
  /** Any browser-valid CSS color used for the label. */
  textColor?: string;
  /** Keeps the white highlights from the source artwork white while recoloring. */
  gloss?: boolean;
  /** A complete CSS text-shadow value, or false to remove the label shadow. */
  textShadow?: string | false;
  /** Stroke color, or false to remove the label stroke. */
  textStroke?: string | false;
  /** Label stroke width in CSS pixels. */
  textStrokeWidth?: number;
  size?: GameButtonSize;
}

type GameButtonStyle = CSSProperties & {
  "--game-button-text": string;
  "--game-button-text-shadow": string;
  "--game-button-text-stroke": string;
  "--game-button-text-stroke-width": string;
};

function rgbToHsv(r: number, g: number, b: number) {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  let hue = 0;

  if (delta) {
    if (max === red) hue = ((green - blue) / delta) % 6;
    else if (max === green) hue = (blue - red) / delta + 2;
    else hue = (red - green) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }

  return [hue, max ? delta / max : 0, max] as const;
}

function hsvToRgb(hue: number, saturation: number, value: number) {
  const chroma = value * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const match = value - chroma;
  const rgb =
    hue < 60
      ? [chroma, x, 0]
      : hue < 120
        ? [x, chroma, 0]
        : hue < 180
          ? [0, chroma, x]
          : hue < 240
            ? [0, x, chroma]
            : hue < 300
              ? [x, 0, chroma]
              : [chroma, 0, x];

  return rgb.map((channel) => Math.round((channel + match) * 255));
}

function resolveCssColor(color: string) {
  const probe = document.createElement("span");
  probe.style.color = color;
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  document.body.appendChild(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();

  const channels = resolved.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  return channels?.length === 3 ? channels : [245, 179, 1];
}

function loadMasterArtwork() {
  if (masterPromise) return masterPromise;

  masterPromise = new Promise<HTMLCanvasElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const atlas = document.createElement("canvas");
        atlas.width = ATLAS_SIZE;
        atlas.height = ATLAS_SIZE;
        const context = atlas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Canvas 2D context is unavailable");

        context.drawImage(image, 0, 0);
        const imageData = context.getImageData(0, 0, ATLAS_SIZE, ATLAS_SIZE);
        const pixels = imageData.data;
        const background = [pixels[8], pixels[9], pixels[10]];
        const difference = (index: number) => {
          const offset = index * 4;
          return Math.max(
            Math.abs(pixels[offset] - background[0]),
            Math.abs(pixels[offset + 1] - background[1]),
            Math.abs(pixels[offset + 2] - background[2]),
          );
        };
        const seen = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE);
        const stack: number[] = [];

        for (let x = 0; x < ATLAS_SIZE; x += 1) {
          stack.push(x, (ATLAS_SIZE - 1) * ATLAS_SIZE + x);
        }
        for (let y = 0; y < ATLAS_SIZE; y += 1) {
          stack.push(y * ATLAS_SIZE, y * ATLAS_SIZE + ATLAS_SIZE - 1);
        }

        while (stack.length) {
          const index = stack.pop();
          if (index === undefined || seen[index]) continue;
          seen[index] = 1;
          if (difference(index) > 42) continue;
          pixels[index * 4 + 3] = 0;
          const x = index % ATLAS_SIZE;
          const y = Math.floor(index / ATLAS_SIZE);
          if (x > 0) stack.push(index - 1);
          if (x < ATLAS_SIZE - 1) stack.push(index + 1);
          if (y > 0) stack.push(index - ATLAS_SIZE);
          if (y < ATLAS_SIZE - 1) stack.push(index + ATLAS_SIZE);
        }

        const isTransparent = (index: number) => pixels[index * 4 + 3] === 0;
        for (let y = 1; y < ATLAS_SIZE - 1; y += 1) {
          for (let x = 1; x < ATLAS_SIZE - 1; x += 1) {
            const index = y * ATLAS_SIZE + x;
            if (isTransparent(index)) continue;
            const touchesTransparency =
              isTransparent(index - 1) ||
              isTransparent(index + 1) ||
              isTransparent(index - ATLAS_SIZE) ||
              isTransparent(index + ATLAS_SIZE) ||
              isTransparent(index - ATLAS_SIZE - 1) ||
              isTransparent(index - ATLAS_SIZE + 1) ||
              isTransparent(index + ATLAS_SIZE - 1) ||
              isTransparent(index + ATLAS_SIZE + 1);
            if (!touchesTransparency) continue;

            const edgeDifference = difference(index);
            if (edgeDifference < 110) pixels[index * 4 + 3] = 0;
            else if (edgeDifference < 190) {
              pixels[index * 4 + 3] = Math.min(
                pixels[index * 4 + 3],
                Math.round((255 * (edgeDifference - 110)) / 80),
              );
            }
          }
        }
        context.putImageData(imageData, 0, 0);

        const master = document.createElement("canvas");
        master.width = SOURCE.width;
        master.height = SOURCE.height;
        const masterContext = master.getContext("2d", { willReadFrequently: true });
        if (!masterContext) throw new Error("Canvas 2D context is unavailable");
        masterContext.drawImage(
          atlas,
          SOURCE.x,
          SOURCE.y,
          SOURCE.width,
          SOURCE.height,
          0,
          0,
          SOURCE.width,
          SOURCE.height,
        );
        resolve(master);
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = () => reject(new Error(`Unable to load ${ATLAS_URL}`));
    image.src = ATLAS_URL;
  });

  return masterPromise;
}

function makeVariant(master: HTMLCanvasElement, color: string, gloss: boolean) {
  const rgb = resolveCssColor(color);
  const key = `${rgb.join(",")}|${gloss ? "gloss" : "tinted"}`;
  const cached = variantCache.get(key);
  if (cached) return cached;

  const [targetHue] = rgbToHsv(rgb[0], rgb[1], rgb[2]);
  const canvas = document.createElement("canvas");
  canvas.width = master.width;
  canvas.height = master.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas 2D context is unavailable");
  context.drawImage(master, 0, 0);

  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;
  for (let index = 0; index < pixels.length; index += 4) {
    if (!pixels[index + 3]) continue;
    const [, saturation, value] = rgbToHsv(pixels[index], pixels[index + 1], pixels[index + 2]);
    const isWhite = saturation < 0.1;
    if (gloss && isWhite) continue;
    const nextSaturation = isWhite ? 0.5 : Math.min(1, saturation * 1.05);
    const nextValue = isWhite ? value * 0.95 : value;
    const [red, green, blue] = hsvToRgb(targetHue, nextSaturation, nextValue);
    pixels[index] = red;
    pixels[index + 1] = green;
    pixels[index + 2] = blue;
  }
  context.putImageData(imageData, 0, 0);

  if (variantCache.size >= VARIANT_CACHE_LIMIT) {
    const oldestKey = variantCache.keys().next().value;
    if (oldestKey) variantCache.delete(oldestKey);
  }
  variantCache.set(key, canvas);
  return canvas;
}

function drawNineSlice(target: HTMLCanvasElement, source: HTMLCanvasElement, width: number, height: number) {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  target.width = Math.max(1, Math.round(width * pixelRatio));
  target.height = Math.max(1, Math.round(height * pixelRatio));
  target.style.width = `${width}px`;
  target.style.height = `${height}px`;

  const context = target.getContext("2d");
  if (!context) return;
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);

  const destinationCap = Math.min(Math.round(SOURCE_CAP * (height / SOURCE.height)), width / 2);
  const sourceWidths = [SOURCE_CAP, SOURCE.width - SOURCE_CAP * 2, SOURCE_CAP];
  const sourceHeights = [SOURCE_CAP, SOURCE.height - SOURCE_CAP * 2, SOURCE_CAP];
  const destinationWidths = [destinationCap, Math.max(0, width - destinationCap * 2), destinationCap];
  const destinationHeights = [destinationCap, Math.max(0, height - destinationCap * 2), destinationCap];

  let sourceY = 0;
  let destinationY = 0;
  for (let row = 0; row < 3; row += 1) {
    let sourceX = 0;
    let destinationX = 0;
    for (let column = 0; column < 3; column += 1) {
      context.drawImage(
        source,
        sourceX,
        sourceY,
        sourceWidths[column],
        sourceHeights[row],
        destinationX,
        destinationY,
        destinationWidths[column],
        destinationHeights[row],
      );
      sourceX += sourceWidths[column];
      destinationX += destinationWidths[column];
    }
    sourceY += sourceHeights[row];
    destinationY += destinationHeights[row];
  }
}

export function GameButton({
  children,
  className,
  color = "#f5b301",
  gloss = true,
  size = "default",
  style,
  textColor = "#4a0000",
  textShadow = "0 2px 4px rgb(0 0 0 / 30%)",
  textStroke = false,
  textStrokeWidth = 2,
  type = "button",
  ...props
}: GameButtonProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [artState, setArtState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | undefined;

    loadMasterArtwork()
      .then((master) => {
        if (cancelled) return;
        const variant = makeVariant(master, color, gloss);
        const redraw = () => {
          const button = buttonRef.current;
          const canvas = canvasRef.current;
          if (!button || !canvas) return;
          const bounds = button.getBoundingClientRect();
          drawNineSlice(canvas, variant, bounds.width, bounds.height);
        };
        redraw();
        observer = new ResizeObserver(redraw);
        if (buttonRef.current) observer.observe(buttonRef.current);
        setArtState("ready");
      })
      .catch(() => {
        if (!cancelled) setArtState("error");
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [color, gloss, size]);

  const gameButtonStyle: GameButtonStyle = {
    ...style,
    "--game-button-text": textColor,
    "--game-button-text-shadow": textShadow || "none",
    "--game-button-text-stroke": textStroke || "transparent",
    "--game-button-text-stroke-width": textStroke === false ? "0px" : `${textStrokeWidth}px`,
  };

  return (
    <button
      className={cn(styles.button, styles[size], className)}
      data-art-state={artState}
      ref={buttonRef}
      style={gameButtonStyle}
      type={type}
      {...props}
    >
      <canvas aria-hidden="true" className={styles.artwork} ref={canvasRef} />
      <span className={styles.label}>{children}</span>
    </button>
  );
}
