import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex w-fit items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.12em] [&_svg]:size-3",
  {
    variants: {
      variant: {
        default: "border-border bg-surface-elevated text-text-muted",
        outline: "border-border bg-transparent text-text-muted",
        ice: "border-ice/30 bg-ice/10 text-ice",
        gold: "border-cash-coin/30 bg-cash-coin/10 text-cash-coin",
        silver: "border-voucher/30 bg-voucher/10 text-voucher",
        success: "border-success/30 bg-success/10 text-success",
        danger: "border-danger/40 bg-danger/10 text-danger",
        combat: "border-combat/40 bg-combat/10 text-combat",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
