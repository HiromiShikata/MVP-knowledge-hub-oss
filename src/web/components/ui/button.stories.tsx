import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button";

const meta = {
	title: "Components/UI/Button",
	component: Button,
	args: { children: "ログイン" },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = { args: { variant: "primary" } };
export const Secondary: Story = { args: { variant: "secondary" } };
export const Danger: Story = { args: { variant: "danger", children: "解約を申告" } };
export const Text: Story = { args: { variant: "text", children: "パスワードを忘れた" } };
export const Small: Story = { args: { size: "sm", variant: "secondary", children: "前へ" } };
export const Disabled: Story = { args: { disabled: true } };
