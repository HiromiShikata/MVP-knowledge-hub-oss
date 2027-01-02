import { Tabs as TabsPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export const Tabs = TabsPrimitive.Root;

export const TabsList = ({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) => (
	<TabsPrimitive.List className={cn("flex gap-1 border-b border-line", className)} {...props} />
);

export const TabsTrigger = ({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) => (
	<TabsPrimitive.Trigger
		className={cn(
			"-mb-px cursor-pointer border-b-2 border-transparent px-4 py-2.5 text-[15px] font-bold text-grey-600 outline-none",
			"focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-blue-600",
			"data-[state=active]:border-ink-900 data-[state=active]:text-ink-900 disabled:cursor-not-allowed disabled:text-grey-600",
			className,
		)}
		{...props}
	/>
);

export const TabsContent = ({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) => (
	<TabsPrimitive.Content className={cn("outline-none", className)} {...props} />
);
