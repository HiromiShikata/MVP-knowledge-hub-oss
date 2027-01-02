import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export const Table = ({ className, ...props }: HTMLAttributes<HTMLTableElement>) => (
	<div className="w-full overflow-x-auto">
		<table className={cn("w-full border-collapse text-[15px] text-ink-900", className)} {...props} />
	</div>
);

export const TableHeader = ({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) => <thead className={cn("bg-surface", className)} {...props} />;

export const TableBody = ({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) => <tbody className={cn(className)} {...props} />;

export const TableRow = ({ className, ...props }: HTMLAttributes<HTMLTableRowElement>) => (
	<tr className={cn("border-b border-line last:border-b-0", className)} {...props} />
);

export const TableHead = ({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) => (
	<th className={cn("px-3 py-3 text-left text-[13px] font-bold text-grey-600", className)} scope="col" {...props} />
);

export const TableCell = ({ className, numeric = false, ...props }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) => (
	<td className={cn("px-3 py-3 align-middle", numeric && "text-right tabular-nums", className)} {...props} />
);
