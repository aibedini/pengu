import Image from "next/image";

import { cn } from "@/lib/utils";

/**
 * Handoff artwork from /public/play. Artwork only: controls use lucide icons.
 * The supplied PNGs are small prototype crops; swap the files, not the code,
 * when the hi-res set arrives.
 */
export function Art({
  src,
  size = 24,
  alt = "",
  className,
}: {
  src: string;
  size?: number;
  alt?: string;
  className?: string;
}) {
  return (
    <Image
      src={`/play/${src}.png`}
      width={size}
      height={size}
      alt={alt}
      aria-hidden={alt === "" ? true : undefined}
      className={cn("shrink-0 object-contain", className)}
      unoptimized
    />
  );
}
