import { BookOpen } from "lucide-react";
import { Card } from "../../components/ui/card";
import { EmptyState } from "../../components/ui/empty-state";

export const HomePage = () => (
	<Card>
		<EmptyState icon={BookOpen} title="ナレッジはまだありません" />
	</Card>
);
