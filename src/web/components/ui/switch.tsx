import { Switch as SwitchPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export const Switch = ({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) => (
	<SwitchPrimitive.Root
		className={cn(
			"inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-ink-900 bg-white p-0.5 outline-none",
			"focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-blue-600",
			"data-[state=checked]:bg-ink-900 disabled:cursor-not-allowed disabled:border-grey-100 disabled:bg-grey-100",
			className,
		)}
		{...props}
	>
		<SwitchPrimitive.Thumb className="block size-5 rounded-full bg-ink-900 transition-transform data-[state=checked]:translate-x-5 data-[state=checked]:bg-white" />
	</SwitchPrimitive.Root>
);
