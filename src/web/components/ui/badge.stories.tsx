import type { Meta, StoryObj } from "@storybook/react-vite";
import { BookOpen } from "lucide-react";
import { Badge } from "./badge";

const meta = {
	title: "Components/UI/Badge",
	component: Badge,
	args: { children: "Owner" },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Solid: Story = { args: { variant: "solid" } };
export const Outline: Story = { args: { variant: "outline" } };
export const Muted: Story = {
	args: {
		variant: "muted",
		children: (
			<>
				<BookOpen />
				準備中
			</>
		),
	},
};
