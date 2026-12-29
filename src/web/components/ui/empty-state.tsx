import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type EmptyStateProps = { icon: LucideIcon; title: string; action?: ReactNode };

export const EmptyState = ({ icon: Icon, title, action }: EmptyStateProps) => (
	<div className="flex flex-col items-center gap-3 px-6 py-12 text-center text-ink-900">
		<Icon aria-hidden="true" className="size-8" />
		<p className="font-heading text-base font-medium">{title}</p>
		{action}
	</div>
);
