import type { Meta, StoryObj } from "@storybook/react-vite";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

const meta = {
	title: "Components/UI/Select",
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
	render: () => (
		<div className="w-60">
			<Select defaultValue="all">
				<SelectTrigger aria-label="状態">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value="all">状態: すべて</SelectItem>
					<SelectItem value="active">状態: 有効</SelectItem>
					<SelectItem value="stopped">状態: 停止</SelectItem>
				</SelectContent>
			</Select>
		</div>
	),
};
