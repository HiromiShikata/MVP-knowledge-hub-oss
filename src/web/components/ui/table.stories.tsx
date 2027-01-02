import type { Meta, StoryObj } from "@storybook/react-vite";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table";

const meta = {
	title: "Components/UI/Table",
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
	render: () => (
		<div className="w-[640px]">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>名前</TableHead>
						<TableHead>版</TableHead>
						<TableHead>状態</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					<TableRow>
						<TableCell>項目 A</TableCell>
						<TableCell numeric>3</TableCell>
						<TableCell>有効</TableCell>
					</TableRow>
					<TableRow>
						<TableCell>項目 B</TableCell>
						<TableCell numeric>12</TableCell>
						<TableCell>停止</TableCell>
					</TableRow>
				</TableBody>
			</Table>
		</div>
	),
};
