import type { InputHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export const Input = ({ className, type = "text", ...props }: InputHTMLAttributes<HTMLInputElement>) => (
	<input
		type={type}
		className={cn(
			"h-10 w-full min-w-0 rounded-md border border-line-strong bg-white px-3 text-[15px] text-ink-900 outline-none placeholder:text-grey-600",
			"focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-blue-600",
			"aria-[invalid=true]:border-2 aria-[invalid=true]:border-ink-900",
			"disabled:cursor-not-allowed disabled:border-grey-100 disabled:bg-grey-100 disabled:text-grey-600",
			className,
		)}
		{...props}
	/>
);
