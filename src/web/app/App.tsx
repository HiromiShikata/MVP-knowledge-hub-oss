import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { HomePage } from "../pages/home";
import { LoginPage } from "../pages/login";
import { ShellPage } from "../pages/shell";

export const App = () => (
	<BrowserRouter>
		<Routes>
			<Route path="/login" element={<LoginPage />} />
			<Route element={<ShellPage />}>
				<Route index element={<HomePage />} />
			</Route>
			<Route path="*" element={<Navigate to="/" replace />} />
		</Routes>
	</BrowserRouter>
);
