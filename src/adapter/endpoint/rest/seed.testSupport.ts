import { applyD1Migrations, env } from "cloudflare:test";
import { hashPassword } from "../../../domain/password/passwordHash";

const createdAt = "2026-12-26T00:00:00.000Z";

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
const passwordHash = await hashPassword("ExampleOnlyPassword!2026");
const memberPasswordHash = await hashPassword("ExampleOnlyMemberPassword!2026");
const insertUser =
	"INSERT OR IGNORE INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,?,?,?,?,?,'active',?,?)";
await env.DB.batch([
	env.DB.prepare(
		"INSERT OR IGNORE INTO tenants VALUES ('tenant-example','example','サンプル株式会社','https://example.com/','active',NULL,'2026-12-26T00:00:00.000Z')",
	),
	env.DB.prepare("INSERT OR IGNORE INTO roles VALUES ('owner-role','tenant-example','Owner',1,'2026-12-26T00:00:00.000Z')"),
	env.DB.prepare("INSERT OR IGNORE INTO roles VALUES ('member-role','tenant-example','Member',0,'2026-12-26T00:00:00.000Z')"),
	env.DB.prepare(insertUser).bind("superadmin", null, "全体管理者", "super-admin@example.com", passwordHash, 1, createdAt, createdAt),
	env.DB.prepare(insertUser).bind("owner-user", "tenant-example", "全体管理者", "owner@example.com", passwordHash, 0, createdAt, createdAt),
	env.DB.prepare(insertUser).bind("member-user", "tenant-example", "Member", "member@example.com", memberPasswordHash, 0, createdAt, createdAt),
	env.DB.prepare("INSERT OR IGNORE INTO user_roles (user_id,role_id) VALUES ('owner-user','owner-role')"),
	env.DB.prepare("INSERT OR IGNORE INTO user_roles (user_id,role_id) VALUES ('member-user','member-role')"),
]);
await env.DB.batch([
	env.DB.prepare("INSERT OR IGNORE INTO plans VALUES ('plan-test','Test plan',1,'month',10,'price_test_example')"),
	env.DB.prepare(
		"INSERT OR IGNORE INTO subscriptions VALUES ('sub_seed_example','tenant-example','plan-test','cus_seed_example','active',0,'2099-01-01T00:00:00.000Z',NULL,0,?,?)",
	).bind(createdAt, createdAt),
]);
