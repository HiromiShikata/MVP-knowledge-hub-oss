import type { Meta, StoryObj } from "@storybook/react-vite";
import { Card, CardContent, CardHeader, CardTitle } from "./card";

const meta = {
	title: "Components/UI/Card",
	component: Card,
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithHeaderAndContent: Story = {
	render: () => (
		<Card className="w-80">
			<CardHeader>
				<CardTitle>見出し</CardTitle>
			</CardHeader>
			<CardContent>本文の領域</CardContent>
		</Card>
	),
};
