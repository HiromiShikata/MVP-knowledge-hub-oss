import { BookOpen, LogOut, type LucideIcon, Menu } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ModalScreen } from "../ui/modal-screen";

export type AppLayoutNavigationItem = { label: string; to: string; icon: LucideIcon; current: boolean };

export type AppLayoutNavigationGroup = { label: string; items: AppLayoutNavigationItem[] };

export type NavigationLinkProps = { to: string; current: boolean; className: string; children: ReactNode };

export type AppLayoutProps = {
	productName: string;
	tenantName: string | null;
	userName: string;
	isOwner: boolean;
	navigation: AppLayoutNavigationGroup[];
	renderLink: (props: NavigationLinkProps) => ReactNode;
	onLogout: () => void;
	children: ReactNode;
};

const linkClassName = (current: boolean) =>
	`flex h-10 items-center gap-3 rounded-md px-3 text-[15px] font-bold outline-none focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
		current ? "bg-ink-50 text-ink-900 shadow-[inset_3px_0_0_var(--color-ink-900)]" : "text-ink-800 hover:bg-ink-50"
	}`;

const navigationLinks = (groups: AppLayoutNavigationGroup[], renderLink: AppLayoutProps["renderLink"], onItemClick?: () => void) =>
	groups.map((group) => (
		<section key={group.label} aria-label={group.label} className="grid gap-1 not-first:mt-6">
			<h2 className="px-3 pb-1 text-[13px] font-bold text-grey-600">{group.label}</h2>
			<ul className="grid gap-1">
				{group.items.map((item) => {
					const Icon = item.icon;
					return (
						<li key={item.to} onClickCapture={onItemClick}>
							{renderLink({
								to: item.to,
								current: item.current,
								className: linkClassName(item.current),
								children: (
									<>
										<Icon aria-hidden="true" className="size-5 shrink-0" />
										{item.label}
									</>
								),
							})}
						</li>
					);
				})}
			</ul>
		</section>
	));

export const AppLayout = ({ productName, tenantName, userName, isOwner, navigation, renderLink, onLogout, children }: AppLayoutProps) => {
	const [menuOpen, setMenuOpen] = useState(false);
	return (
		<div className="grid min-h-dvh grid-rows-[56px_1fr] bg-white text-ink-900">
			<header className="flex items-center justify-between gap-2 border-b border-line px-4 min-[821px]:gap-4">
				<div className="flex min-w-0 items-center gap-2 min-[821px]:gap-3">
					<Button variant="secondary" size="sm" className="min-[821px]:hidden" aria-label="メニュー" onClick={() => setMenuOpen(true)}>
						<Menu aria-hidden="true" />
					</Button>
					<span className="flex shrink-0 items-center gap-2 whitespace-nowrap font-heading text-lg font-medium min-[821px]:text-xl">
						<BookOpen aria-hidden="true" className="size-6" />
						{productName}
					</span>
					{tenantName ? <span className="hidden truncate text-[13px] text-grey-600 min-[821px]:inline">{tenantName}</span> : null}
				</div>
				<div className="flex shrink-0 items-center gap-2 min-[821px]:gap-3">
					{isOwner ? <Badge variant="outline">Owner</Badge> : null}
					<span className="hidden text-[15px] font-bold min-[821px]:inline">{userName}</span>
					<Button variant="text" size="sm" onClick={onLogout}>
						<LogOut aria-hidden="true" />
						ログアウト
					</Button>
				</div>
			</header>
			<div className="grid min-h-0 grid-cols-1 min-[821px]:grid-cols-[232px_1fr]">
				<nav aria-label="主要な項目" className="hidden border-r border-line p-4 min-[821px]:block">
					{navigationLinks(navigation, renderLink)}
				</nav>
				<main className="min-w-0 p-4 min-[821px]:p-8">{children}</main>
			</div>
			<ModalScreen open={menuOpen} onOpenChange={setMenuOpen} title={productName}>
				<nav aria-label="主要な項目">{navigationLinks(navigation, renderLink, () => setMenuOpen(false))}</nav>
			</ModalScreen>
		</div>
	);
};
