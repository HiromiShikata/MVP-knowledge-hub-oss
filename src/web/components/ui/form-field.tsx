import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "./badge";
import { Label } from "./label";

export type FormFieldProps = {
	id: string;
	label: string;
	required?: boolean;
	error?: string | null;
	children: ReactNode;
};

export const FormField = ({ id, label, required = false, error = null, children }: FormFieldProps) => (
	<div className="grid gap-1.5">
		<div className="flex items-center gap-2">
			<Label htmlFor={id}>{label}</Label>
			{required ? (
				<Badge variant="solid" className="h-4 px-1 text-[10px]">
					必須
				</Badge>
			) : null}
		</div>
		{children}
		{error ? (
			<p id={`${id}-error`} className="flex items-center gap-1 text-[13px] font-bold text-ink-900">
				<CircleAlert aria-hidden="true" className="size-3.5" />
				{error}
			</p>
		) : null}
	</div>
);
