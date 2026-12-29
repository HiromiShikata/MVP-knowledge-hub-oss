import type { ReactNode } from "react";

export type PageHeadingProps = { title: string; actions?: ReactNode };

export const PageHeading = ({ title, actions }: PageHeadingProps) => (
	<div className="flex flex-wrap items-center justify-between gap-4">
		<h1 className="font-heading text-2xl font-medium text-ink-900">{title}</h1>
		{actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
	</div>
);
