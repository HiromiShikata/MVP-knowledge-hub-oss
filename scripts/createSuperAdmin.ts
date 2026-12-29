import { execFileSync } from "node:child_process";
import { pbkdf2Sync, randomBytes, randomUUID } from "node:crypto";

type SuperAdminCredentials = {
	SUPERADMIN_EMAIL: string;
	SUPERADMIN_NAME: string;
	SUPERADMIN_PASSWORD: string;
};

type ExecuteWrangler = (argumentsList: string[]) => void;

const sqlString = (value: string | null) => (value === null ? "NULL" : `'${value.replaceAll("'", "''")}'`);

export const runCreateSuperAdmin = async (
	argumentList: string[],
	execute: ExecuteWrangler = (wranglerArguments) => execFileSync("npx", wranglerArguments, { stdio: "inherit" }),
	credentials: SuperAdminCredentials = {
		SUPERADMIN_EMAIL: process.env.SUPERADMIN_EMAIL ?? "",
		SUPERADMIN_NAME: process.env.SUPERADMIN_NAME ?? "",
		SUPERADMIN_PASSWORD: process.env.SUPERADMIN_PASSWORD ?? "",
	},
) => {
	const environmentFlag = argumentList[0];
	const environment = environmentFlag?.startsWith("--env=") ? environmentFlag.slice("--env=".length) : environmentFlag === "--env" ? argumentList[1] : null;
	if (environment !== "production") throw new Error("usage: createSuperAdmin --env=production");
	const email = credentials.SUPERADMIN_EMAIL.trim().toLowerCase();
	const name = credentials.SUPERADMIN_NAME.trim();
	const password = credentials.SUPERADMIN_PASSWORD;
	if (!email || !name || !password) throw new Error("SUPERADMIN_EMAIL, SUPERADMIN_NAME, and SUPERADMIN_PASSWORD are required");
	const salt = randomBytes(16);
	const digest = pbkdf2Sync(password, salt, 100000, 32, "sha256").toString("hex");
	const passwordHash = `pbkdf2$${salt.toString("hex")}$${digest}`;
	const sql = `INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at)
SELECT ${sqlString(randomUUID())},NULL,${sqlString(name)},${sqlString(email)},${sqlString(passwordHash)},1,'active',NULL,${sqlString(new Date().toISOString())}
WHERE NOT EXISTS (SELECT 1 FROM users WHERE lower(email)=lower(${sqlString(email)}));`;
	execute(["wrangler", "d1", "execute", "mvp-knowledge-hub", "--command", sql, "--config", "wrangler.toml", "--remote"]);
};

if (import.meta.url === `file://${process.argv[1]}`) {
	runCreateSuperAdmin(process.argv.slice(2)).catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : error);
		process.exitCode = 1;
	});
}
