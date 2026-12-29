import { cva, type VariantProps } from "class-variance-authority";
import { CircleAlert, Info } from "lucide-react";
import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../../lib/utils";

export const alertVariants = cva("flex items-start gap-3 rounded-md border px-4 py-3 text-[15px] [&_svg]:mt-0.5 [&_svg]:size-5 [&_svg]:shrink-0", {
	variants: {
		variant: {
			notice: "border-line-strong bg-ink-50 text-ink-900",
			failed: "border-ink-900 bg-ink-900 text-white",
		},
	},
	defaultVariants: { variant: "notice" },
});

export type AlertProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & VariantProps<typeof alertVariants> & { children: ReactNode };

export const Alert = ({ className, variant, children, ...props }: AlertProps) => (
	<div role="alert" className={cn(alertVariants({ variant }), className)} {...props}>
		{variant === "failed" ? <CircleAlert aria-hidden="true" /> : <Info aria-hidden="true" />}
		<div className="min-w-0 font-bold">{children}</div>
	</div>
);
