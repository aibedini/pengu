"use client";

import * as React from "react";
import * as ProgressPrimitive from "@radix-ui/react-progress";

import { cn } from "@/lib/utils";

function Progress({
  className,
  value = 0,
  indicatorClassName,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> & {
  indicatorClassName?: string;
}) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={cn(
        "relative h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(
          // Fills from the start side: right in Persian.
          "h-full w-full flex-1 rounded-full bg-ice transition-transform duration-700 ease-out-expo rtl:[translate:calc(var(--p)*1%)_0] ltr:[translate:calc(var(--p)*-1%)_0]",
          indicatorClassName
        )}
        style={{ "--p": 100 - (value ?? 0) } as React.CSSProperties}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };
