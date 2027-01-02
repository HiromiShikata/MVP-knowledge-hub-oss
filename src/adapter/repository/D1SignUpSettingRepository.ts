import type { SignUpSettingRepository } from "../../domain/usecase/adapter-interface/SignUpRepositories";

export class D1SignUpSettingRepository implements SignUpSettingRepository {
	constructor(private readonly database: D1Database) {}

	async isOpen() {
		const row = await this.database.prepare("SELECT is_open FROM sign_up_settings WHERE id='default'").first<{ is_open: number }>();
		return row?.is_open === 1;
	}

	async setOpen(isOpen: boolean, updatedAt: string) {
		await this.database
			.prepare(
				"INSERT INTO sign_up_settings (id,is_open,updated_at) VALUES ('default',?,?) ON CONFLICT(id) DO UPDATE SET is_open=excluded.is_open,updated_at=excluded.updated_at",
			)
			.bind(isOpen ? 1 : 0, updatedAt)
			.run();
	}
}
