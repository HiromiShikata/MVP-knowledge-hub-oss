import { BookOpen } from "lucide-react";
import { PageHeading } from "../../components/layout/PageHeading";
import { Card } from "../../components/ui/card";
import { EmptyState } from "../../components/ui/empty-state";

export const HomePage = () => (
	<div className="grid gap-6">
		<PageHeading title="ホーム" />
		<Card>
			<EmptyState icon={BookOpen} title="ナレッジはまだありません" />
		</Card>
	</div>
);
