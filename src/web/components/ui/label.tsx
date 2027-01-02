import { Label as LabelPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export const Label = ({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) => (
	<LabelPrimitive.Root className={cn("text-sm font-bold text-ink-900 peer-disabled:text-grey-600", className)} {...props} />
);
