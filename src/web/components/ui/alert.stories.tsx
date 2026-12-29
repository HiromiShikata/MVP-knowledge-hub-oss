import type { Meta, StoryObj } from "@storybook/react-vite";
import { Alert } from "./alert";

const meta = {
	title: "Components/UI/Alert",
	component: Alert,
	args: { children: "取り込みに失敗しました" },
} satisfies Meta<typeof Alert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Notice: Story = { args: { variant: "notice", className: "w-96" } };
export const Failed: Story = { args: { variant: "failed", className: "w-96" } };
