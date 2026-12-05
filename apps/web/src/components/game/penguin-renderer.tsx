import Image from "next/image";
import { HardHat, Shirt, Zap } from "lucide-react";

import { cn } from "@/lib/utils";
import type { EquipmentSlot, PenguinLayer } from "@/lib/types";
import { itemName, slotName } from "@/lib/fa";

const BASE_ASSET = "/assets/penguin/base.svg";

const slotIcons: Record<EquipmentSlot, typeof HardHat> = {
  HEAD: HardHat,
  BODY: Shirt,
  GADGET: Zap,
  TACTIC: Zap,
};

const slotAnchors: Record<EquipmentSlot, string> = {
  HEAD: "top-[6%] left-1/2 -translate-x-1/2",
  BODY: "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/4",
  GADGET: "bottom-[14%] right-[14%]",
  TACTIC: "bottom-[14%] left-[14%]",
};

/**
 * Layered penguin: base silhouette + absolutely-positioned equipment layers.
 * A layer with assetUrl === null renders a dashed placeholder chip (contract rule).
 */
export function PenguinRenderer({
  layers = [],
  className,
}: {
  layers?: PenguinLayer[];
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative aspect-square w-full overflow-hidden rounded-2xl border border-border bg-surface-elevated",
        className
      )}
    >
      <Image
        src={BASE_ASSET}
        alt="پنگوئن"
        fill
        priority
        className="object-contain p-[12%]"
      />
      {layers.map((layer) => {
        if (layer.assetUrl) {
          return (
            <Image
              key={layer.slot}
              src={layer.assetUrl}
              alt={layer.itemName ? itemName(layer.itemName) : (slotName[layer.slot as EquipmentSlot] ?? layer.slot)}
              fill
              className="object-contain p-[12%]"
            />
          );
        }
        const Icon = slotIcons[layer.slot];
        return (
          <div
            key={layer.slot}
            className={cn(
              "absolute flex items-center gap-1 rounded-md border border-dashed border-border-strong bg-surface/80 px-1.5 py-1",
              slotAnchors[layer.slot]
            )}
            title={`${slotName[layer.slot as EquipmentSlot] ?? ""} خالیه`}
          >
            <Icon className="size-3 text-text-muted" strokeWidth={1.5} />
            <span className="text-[9px] font-medium uppercase tracking-[0.14em] text-text-muted">
              {slotName[layer.slot as EquipmentSlot] ?? layer.slot}
            </span>
          </div>
        );
      })}
    </div>
  );
}
