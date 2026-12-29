import type { Meta, StoryObj } from "@storybook/react-vite";
import { LoginForm } from "./LoginForm";

const meta = {
	title: "Pages/Login/LoginForm",
	component: LoginForm,
	parameters: { layout: "fullscreen" },
	args: {
		errorText: null,
		isPending: false,
		operatorName: "サンプル株式会社",
		termsUrl: "https://example.com/terms",
		onSubmit: () => {},
	},
} satisfies Meta<typeof LoginForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Failed: Story = { args: { errorText: "メールアドレスまたはパスワードが正しくありません" } };
export const Pending: Story = { args: { isPending: true } };
