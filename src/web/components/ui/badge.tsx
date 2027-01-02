import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export const badgeVariants = cva("inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-sm px-2 text-xs font-bold [&_svg]:size-3.5 [&_svg]:shrink-0", {
	variants: {
		variant: {
			solid: "bg-ink-900 text-white",
			outline: "border border-ink-900 bg-white text-ink-900",
			muted: "border border-line-strong bg-white text-grey-600",
		},
	},
	defaultVariants: { variant: "outline" },
});

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>;

export const Badge = ({ className, variant, ...props }: BadgeProps) => <span className={cn(badgeVariants({ variant }), className)} {...props} />;
