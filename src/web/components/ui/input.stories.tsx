import type { Meta, StoryObj } from "@storybook/react-vite";
import { Input } from "./input";

const meta = {
	title: "Components/UI/Input",
	component: Input,
	args: { placeholder: "タイトル、URL で探す", className: "w-80" },
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Invalid: Story = { args: { "aria-invalid": true, defaultValue: "value" } };
export const Disabled: Story = { args: { disabled: true, defaultValue: "value" } };
