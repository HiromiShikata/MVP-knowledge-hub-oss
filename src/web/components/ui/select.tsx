import { Check, ChevronDown } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/utils";

export const Select = SelectPrimitive.Root;

export const SelectTrigger = ({ className, children, ...props }: ComponentProps<typeof SelectPrimitive.Trigger>) => (
	<SelectPrimitive.Trigger
		className={cn(
			"flex h-10 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border border-line-strong bg-white px-3 text-[15px] text-ink-900 outline-none",
			"focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-blue-600",
			"data-[placeholder]:text-grey-600 disabled:cursor-not-allowed disabled:border-grey-100 disabled:bg-grey-100 disabled:text-grey-600",
			className,
		)}
		{...props}
	>
		{children}
		<SelectPrimitive.Icon asChild>
			<ChevronDown aria-hidden="true" className="size-4 shrink-0" />
		</SelectPrimitive.Icon>
	</SelectPrimitive.Trigger>
);

export const SelectValue = SelectPrimitive.Value;

export const SelectContent = ({ className, children, ...props }: ComponentProps<typeof SelectPrimitive.Content>) => (
	<SelectPrimitive.Portal>
		<SelectPrimitive.Content
			position="popper"
			sideOffset={4}
			className={cn("z-50 max-h-72 min-w-(--radix-select-trigger-width) overflow-hidden rounded-md border border-ink-900 bg-white", className)}
			{...props}
		>
			<SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
		</SelectPrimitive.Content>
	</SelectPrimitive.Portal>
);

export const SelectItem = ({ className, children, ...props }: ComponentProps<typeof SelectPrimitive.Item> & { children: ReactNode }) => (
	<SelectPrimitive.Item
		className={cn(
			"relative flex cursor-pointer select-none items-center gap-2 rounded-sm py-2 pr-8 pl-3 text-[15px] text-ink-900 outline-none",
			"data-[highlighted]:bg-ink-50 data-[disabled]:text-grey-600 data-[disabled]:cursor-not-allowed",
			className,
		)}
		{...props}
	>
		<SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
		<SelectPrimitive.ItemIndicator className="absolute right-3">
			<Check aria-hidden="true" className="size-4" />
		</SelectPrimitive.ItemIndicator>
	</SelectPrimitive.Item>
);
