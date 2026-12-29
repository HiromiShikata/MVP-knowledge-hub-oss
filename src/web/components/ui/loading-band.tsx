export type LoadingBandProps = { label: string };

export const LoadingBand = ({ label }: LoadingBandProps) => (
	<div role="status" aria-live="polite" className="grid gap-2 bg-surface p-5">
		<span className="sr-only">{label}</span>
		<div aria-hidden="true" className="h-3 w-2/3 animate-pulse rounded-sm bg-line" />
		<div aria-hidden="true" className="h-3 w-1/2 animate-pulse rounded-sm bg-line" />
	</div>
);
