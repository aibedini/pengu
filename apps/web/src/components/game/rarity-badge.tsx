import { cn } from "@/lib/utils";
import type { Rarity } from "@/lib/types";
import { rarityName } from "@/lib/fa";

const rarityStyles: Record<Rarity, string> = {
  COMMON: "border-common/40 bg-common/10 text-common",
  RARE: "border-rare/40 bg-rare/10 text-rare",
  EPIC: "border-epic/40 bg-epic/10 text-epic",
  LEGENDARY: "border-legendary/50 bg-legendary/10 text-legendary animate-glow-pulse",
};

export function RarityBadge({
  rarity,
  className,
}: {
  rarity: Rarity;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full border px-2 py-0.5 font-display text-[10px] font-semibold tracking-[0.18em]",
        rarityStyles[rarity],
        className
      )}
    >
      {rarityName[rarity]}
    </span>
  );
}
