import * as React from "react";

import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        "relative overflow-hidden rounded-lg bg-surface-elevated",
        className
      )}
      {...props}
    >
      <div
        aria-hidden
        className="absolute inset-0 animate-shimmer bg-gradient-to-r from-transparent via-text-primary/5 to-transparent"
      />
    </div>
  );
}

export { Skeleton };
