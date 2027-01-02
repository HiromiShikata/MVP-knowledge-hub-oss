import { Check } from "lucide-react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export const Checkbox = ({ className, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) => (
	<CheckboxPrimitive.Root
		className={cn(
			"peer flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-line-strong bg-white outline-none",
			"focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-blue-600",
			"data-[state=checked]:border-ink-900 data-[state=checked]:bg-ink-900 data-[state=checked]:text-white",
			"disabled:cursor-not-allowed disabled:border-grey-100 disabled:bg-grey-100",
			className,
		)}
		{...props}
	>
		<CheckboxPrimitive.Indicator className="flex items-center justify-center">
			<Check className="size-3.5" aria-hidden="true" />
		</CheckboxPrimitive.Indicator>
	</CheckboxPrimitive.Root>
);
