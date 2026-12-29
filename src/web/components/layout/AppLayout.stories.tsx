import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppLayout } from "./AppLayout";

const meta = {
	title: "Components/Layout/AppLayout",
	component: AppLayout,
	parameters: { layout: "fullscreen" },
	args: {
		productName: "ナレッジハブ",
		tenantName: "サンプル組織",
		userName: "全体管理者",
		isOwner: true,
		navigation: [
			{ label: "ナレッジ", to: "/knowledge", current: true },
			{ label: "ユーザー", to: "/users", current: false },
		],
		renderLink: ({ to, className, children }) => (
			<a href={to} className={className}>
				{children}
			</a>
		),
		onLogout: () => {},
		children: <p className="text-[15px]">画面の内容</p>,
	},
} satisfies Meta<typeof AppLayout>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SignedIn: Story = {};
