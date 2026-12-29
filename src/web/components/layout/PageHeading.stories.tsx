import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../ui/button";
import { PageHeading } from "./PageHeading";

const meta = {
	title: "Components/Layout/PageHeading",
	component: PageHeading,
	args: { title: "ホーム" },
} satisfies Meta<typeof PageHeading>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TitleOnly: Story = {};

export const WithAction: Story = {
	args: { actions: <Button>URL を登録</Button> },
};
