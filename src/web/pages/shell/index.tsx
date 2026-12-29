import { Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { productName } from "../../app/config";
import { visibleNavigationItems } from "../../app/navigation";
import { AppLayout } from "../../components/layout/AppLayout";
import { Alert } from "../../components/ui/alert";
import { LoadingBand } from "../../components/ui/loading-band";
import { useCurrentUser } from "./adapter/repository/useCurrentUser";
import { useSessionDelete } from "./adapter/repository/useSessionDelete";

export const ShellPage = () => {
	const location = useLocation();
	const navigate = useNavigate();
	const currentUser = useCurrentUser();
	const sessionDelete = useSessionDelete();
	if (currentUser.status === "unauthenticated") return <Navigate to="/login" replace />;
	if (currentUser.status === "loading") return <LoadingBand label="読み込み中" />;
	if (currentUser.status === "failed") return <Alert variant="failed">利用者の情報を読み込めませんでした。時間をおいて、もう一度お試しください</Alert>;
	const { user } = currentUser;
	return (
		<AppLayout
			productName={productName}
			tenantName={user.tenant?.name ?? null}
			userName={user.name}
			isOwner={user.isOwner}
			navigation={visibleNavigationItems(user.permissions).map((item) => ({
				label: item.label,
				to: item.path,
				current: location.pathname.startsWith(item.path),
			}))}
			renderLink={({ to, current, className, children }) => (
				<NavLink to={to} aria-current={current ? "page" : undefined} className={className}>
					{children}
				</NavLink>
			)}
			onLogout={() => {
				void sessionDelete.remove().then((removed) => {
					if (removed) navigate("/login", { replace: true });
				});
			}}
		>
			{sessionDelete.failed ? <Alert variant="failed">ログアウトできませんでした。時間をおいて、もう一度お試しください</Alert> : null}
			<Outlet />
		</AppLayout>
	);
};
