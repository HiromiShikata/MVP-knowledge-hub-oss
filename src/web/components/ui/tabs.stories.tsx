import type { Meta, StoryObj } from "@storybook/react-vite";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

const meta = {
	title: "Components/UI/Tabs",
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
	render: () => (
		<Tabs defaultValue="overview" className="w-96">
			<TabsList>
				<TabsTrigger value="overview">概要</TabsTrigger>
				<TabsTrigger value="versions">版</TabsTrigger>
			</TabsList>
			<TabsContent value="overview" className="py-4">
				概要の内容
			</TabsContent>
			<TabsContent value="versions" className="py-4">
				版の内容
			</TabsContent>
		</Tabs>
	),
};
