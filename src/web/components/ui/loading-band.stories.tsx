import type { Meta, StoryObj } from "@storybook/react-vite";
import { LoadingBand } from "./loading-band";

const meta = {
	title: "Components/UI/LoadingBand",
	component: LoadingBand,
	args: { label: "読み込み中" },
} satisfies Meta<typeof LoadingBand>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { label: "読み込み中" } };
