import type { Meta, StoryObj } from "@storybook/react-vite";
import { FormField } from "./form-field";
import { Input } from "./input";

const meta = {
	title: "Components/UI/FormField",
	component: FormField,
	args: { id: "example-field", label: "メールアドレス", required: true, children: <Input id="example-field" className="w-80" /> },
} satisfies Meta<typeof FormField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Required: Story = {};
export const WithError: Story = { args: { error: "形式が違います" } };
