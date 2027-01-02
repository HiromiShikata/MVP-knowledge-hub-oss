import type { Meta, StoryObj } from "@storybook/react-vite";
import { AlertModalDialog } from "./alert-modal-dialog";

const meta = {
	title: "Components/UI/AlertModalDialog",
	component: AlertModalDialog,
	args: {
		open: true,
		onOpenChange: () => {},
		title: "解約を申告しますか",
		description: "申告すると、この操作は取り消せません。",
		confirmLabel: "申告する",
		cancelLabel: "戻る",
		onConfirm: () => {},
	},
} satisfies Meta<typeof AlertModalDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};
