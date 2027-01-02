import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export const buttonVariants = cva(
	"inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md font-bold transition-colors outline-none focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:border-grey-100 disabled:bg-grey-100 disabled:text-grey-600 [&_svg]:size-4 [&_svg]:shrink-0",
	{
		variants: {
			variant: {
				primary: "border border-ink-900 bg-ink-900 text-white hover:border-ink-800 hover:bg-ink-800 active:bg-ink-700",
				secondary: "border border-ink-900 bg-white text-ink-900 hover:bg-ink-50 active:bg-ink-100",
				danger: "border-2 border-ink-900 bg-white text-ink-900 hover:bg-ink-50 active:bg-ink-100",
				text: "border border-transparent bg-transparent font-normal text-blue-600 underline underline-offset-4 hover:text-blue-700",
			},
			size: {
				default: "h-10 px-4 text-sm",
				sm: "h-8 px-3 text-[13px]",
			},
		},
		defaultVariants: { variant: "primary", size: "default" },
	},
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants> & { asChild?: boolean };

export const Button = ({ className, variant, size, asChild = false, type = "button", ...props }: ButtonProps) => {
	const Component = asChild ? Slot.Root : "button";
	return <Component className={cn(buttonVariants({ variant, size }), className)} type={asChild ? undefined : type} {...props} />;
};
