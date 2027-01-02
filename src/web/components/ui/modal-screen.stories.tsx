import type { Meta, StoryObj } from "@storybook/react-vite";
import { ModalScreen } from "./modal-screen";

const meta = {
	title: "Components/UI/ModalScreen",
	component: ModalScreen,
	args: {
		open: true,
		onOpenChange: () => {},
		title: "ナレッジハブ",
		children: <p>メニューの内容</p>,
	},
} satisfies Meta<typeof ModalScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};
