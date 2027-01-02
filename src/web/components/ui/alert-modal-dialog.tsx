import { AlertDialog as AlertDialogPrimitive } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "./button";

export type AlertModalDialogProps = {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description?: ReactNode;
	confirmLabel: string;
	cancelLabel: string;
	onConfirm: () => void;
};

export const AlertModalDialog = ({ open, onOpenChange, title, description, confirmLabel, cancelLabel, onConfirm }: AlertModalDialogProps) => (
	<AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
		<AlertDialogPrimitive.Portal>
			<AlertDialogPrimitive.Overlay className="fixed inset-0 z-40 bg-ink-900/40" />
			<AlertDialogPrimitive.Content className="fixed top-1/2 left-1/2 z-50 grid w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border border-ink-900 bg-white p-6 text-ink-900 outline-none">
				<AlertDialogPrimitive.Title className="font-heading text-base font-medium">{title}</AlertDialogPrimitive.Title>
				{description ? <AlertDialogPrimitive.Description className="text-[15px]">{description}</AlertDialogPrimitive.Description> : null}
				<div className="flex justify-end gap-3">
					<AlertDialogPrimitive.Cancel asChild>
						<Button variant="secondary">{cancelLabel}</Button>
					</AlertDialogPrimitive.Cancel>
					<AlertDialogPrimitive.Action asChild>
						<Button variant="primary" onClick={onConfirm}>
							{confirmLabel}
						</Button>
					</AlertDialogPrimitive.Action>
				</div>
			</AlertDialogPrimitive.Content>
		</AlertDialogPrimitive.Portal>
	</AlertDialogPrimitive.Root>
);
