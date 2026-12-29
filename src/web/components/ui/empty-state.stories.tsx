import type { Meta, StoryObj } from "@storybook/react-vite";
import { BookOpen } from "lucide-react";
import { EmptyState } from "./empty-state";

const meta = {
	title: "Components/UI/EmptyState",
	component: EmptyState,
	args: { icon: BookOpen, title: "ナレッジはまだありません" },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
