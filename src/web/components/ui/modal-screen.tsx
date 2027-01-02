import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type { ReactNode } from "react";

export type ModalScreenProps = {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	children: ReactNode;
};

export const ModalScreen = ({ open, onOpenChange, title, children }: ModalScreenProps) => (
	<DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
		<DialogPrimitive.Portal>
			<DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-ink-900/40" />
			<DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-[min(288px,85vw)] flex-col gap-4 border-r border-ink-900 bg-white p-4 text-ink-900 outline-none">
				<div className="flex items-center justify-between">
					<DialogPrimitive.Title className="font-heading text-base font-medium">{title}</DialogPrimitive.Title>
					<DialogPrimitive.Close
						className="inline-flex size-10 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-ink-50 focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-blue-600"
						aria-label="閉じる"
					>
						<X aria-hidden="true" className="size-5" />
					</DialogPrimitive.Close>
				</div>
				{children}
			</DialogPrimitive.Content>
		</DialogPrimitive.Portal>
	</DialogPrimitive.Root>
);
