import * as React from "react";

import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm text-text-primary transition-colors duration-200 ease-out-expo",
        "placeholder:text-text-muted/60",
        "hover:border-border-strong",
        "focus-visible:border-ice-dim focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/40",
        "disabled:cursor-not-allowed disabled:opacity-40",
        "aria-invalid:border-danger aria-invalid:ring-danger/30",
        className
      )}
      {...props}
    />
  );
}

export { Input };
