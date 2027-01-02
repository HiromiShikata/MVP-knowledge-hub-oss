import { hashPassword } from "../../domain/password/passwordHash";

export const examplePassword = "ExampleOnlyPassword!2026";
const createdAt = "2026-12-01T00:00:00.000Z";

export const seedTenant = async (
	database: D1Database,
	tenantId: string,
	subscription: { status: "active" | "ended"; endedAt: string | null } | null,
	options: { ownerEmail?: string } = {},
) => {
	const passwordHash = await hashPassword(examplePassword);
	const owner = `${tenantId}-owner`;
	const member = `${tenantId}-member`;
	const ownerRole = `${tenantId}-owner-role`;
	const memberRole = `${tenantId}-member-role`;
	const organization = `${tenantId}-org`;
	const version = `${tenantId}-version`;
	const question = `${tenantId}-question`;
	const statements = [
		database
			.prepare("INSERT INTO tenants (id,slug,name,website_url,status,notification_email,created_at) VALUES (?,?,?,?,?,?,?)")
			.bind(tenantId, tenantId, `Tenant ${tenantId}`, null, "active", null, createdAt),
		database
			.prepare("INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,?,?,?,?,0,'active',?,?)")
			.bind(owner, tenantId, "Owner", options.ownerEmail ?? `${owner}@example.com`, passwordHash, createdAt, createdAt),
		database
			.prepare("INSERT INTO users (id,tenant_id,name,email,password_hash,is_super_admin,status,consented_at,created_at) VALUES (?,?,?,?,?,0,'active',?,?)")
			.bind(member, tenantId, "Member", `${member}@example.com`, passwordHash, createdAt, createdAt),
		database.prepare("INSERT INTO roles (id,tenant_id,name,is_owner,created_at) VALUES (?,?,?,1,?)").bind(ownerRole, tenantId, "Owner", createdAt),
		database.prepare("INSERT INTO roles (id,tenant_id,name,is_owner,created_at) VALUES (?,?,?,0,?)").bind(memberRole, tenantId, "Member", createdAt),
		database.prepare("INSERT INTO role_permissions (role_id,permission_code) VALUES (?,?)").bind(memberRole, "knowledge.read"),
		database.prepare("INSERT INTO user_roles (user_id,role_id) VALUES (?,?)").bind(owner, ownerRole),
		database
			.prepare("INSERT INTO organizations (id,tenant_id,name,parent_organization_id,created_at) VALUES (?,?,?,NULL,?)")
			.bind(organization, tenantId, "Org", createdAt),
		database.prepare("INSERT INTO user_organizations (user_id,organization_id) VALUES (?,?)").bind(owner, organization),
		database.prepare("INSERT INTO user_viewable_organizations (user_id,organization_id) VALUES (?,?)").bind(owner, organization),
		database
			.prepare("INSERT INTO account_invitations (id,tenant_id,user_id,token_hash,issued_by_user_id,expires_at,used_at,created_at) VALUES (?,?,?,?,?,?,NULL,?)")
			.bind(`${tenantId}-invitation`, tenantId, member, `${tenantId}-invitation-token-hash`, owner, "2099-01-01T00:00:00.000Z", createdAt),
		database
			.prepare("INSERT INTO sessions (id,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?)")
			.bind(`${tenantId}-session`, owner, `${tenantId}-session-token-hash`, "2099-01-01T00:00:00.000Z", createdAt),
		database.prepare("INSERT INTO tenant_two_factor_policies (tenant_id,required) VALUES (?,0)").bind(tenantId),
		database
			.prepare(
				"INSERT INTO tenant_sso_configurations (tenant_id,issuer,client_id,client_secret_ciphertext,email_domain,sso_only,updated_at) VALUES (?,?,?,?,?,0,?)",
			)
			.bind(tenantId, `https://${tenantId}.example.com`, `${tenantId}-client`, `${tenantId}-client-secret-ciphertext`, `${tenantId}.example.com`, createdAt),
		database
			.prepare(
				"INSERT INTO sso_transactions (id,tenant_id,state_hash,browser_hash,nonce_hash,code_verifier_ciphertext,expires_at,used_at,consented_at,created_at) VALUES (?,?,?,?,?,?,?,NULL,NULL,?)",
			)
			.bind(
				`${tenantId}-sso`,
				tenantId,
				`${tenantId}-state-hash`,
				`${tenantId}-browser-hash`,
				`${tenantId}-nonce-hash`,
				`${tenantId}-code-verifier-ciphertext`,
				"2099-01-01T00:00:00.000Z",
				createdAt,
			),
		database.prepare("INSERT INTO user_two_factors (user_id,secret_ciphertext) VALUES (?,?)").bind(owner, `${tenantId}-two-factor-ciphertext`),
		database.prepare("INSERT INTO user_backup_codes (user_id,code_hash,created_at) VALUES (?,?,?)").bind(owner, `${tenantId}-backup-code-hash`, createdAt),
		database
			.prepare("INSERT INTO second_factor_challenges (id,user_id,token_hash,expires_at,created_at) VALUES (?,?,?,?,?)")
			.bind(`${tenantId}-challenge`, owner, `${tenantId}-challenge-token-hash`, "2099-01-01T00:00:00.000Z", createdAt),
		database
			.prepare("INSERT INTO password_resets (id,tenant_id,user_id,token_hash,expires_at,used_at,claim_id,created_at) VALUES (?,?,?,?,?,NULL,NULL,?)")
			.bind(`${tenantId}-password-reset`, tenantId, owner, `${tenantId}-password-reset-token-hash`, "2099-01-01T00:00:00.000Z", createdAt),
		database
			.prepare("INSERT INTO audit_logs (id,tenant_id,actor_user_id,action,target_type,target_id,target_label,created_at) VALUES (?,?,?,?,?,?,?,?)")
			.bind(`${tenantId}-audit`, tenantId, owner, "tenant.created", "tenant", tenantId, `Tenant ${tenantId}`, createdAt),
		database
			.prepare("INSERT INTO knowledge_sources (id,tenant_id,organization_id,url,current_version_id,last_fetched_at,created_at) VALUES (?,?,?,?,NULL,NULL,?)")
			.bind(`${tenantId}-source`, tenantId, organization, `https://${tenantId}.example.test/`, createdAt),
		database
			.prepare("INSERT INTO knowledge_document_versions (id,tenant_id,source_id,version_number,title,body,content_hash,fetched_at) VALUES (?,?,?,1,?,?,?,?)")
			.bind(version, tenantId, `${tenantId}-source`, `Title ${tenantId}`, `searchable-body-${tenantId}`, `${tenantId}-hash`, createdAt),
		database
			.prepare("INSERT INTO knowledge_document_search (version_id,title,body) VALUES (?,?,?)")
			.bind(version, `Title ${tenantId}`, `searchable-body-${tenantId}`),
		database
			.prepare("INSERT INTO knowledge_questions (id,tenant_id,user_id,question,status,answer,created_at) VALUES (?,?,?,?,'answered',?,?)")
			.bind(question, tenantId, owner, "question", "answer", createdAt),
		database
			.prepare("INSERT INTO knowledge_answer_citations (id,tenant_id,question_id,citation_number,version_id) VALUES (?,?,?,1,?)")
			.bind(`${tenantId}-citation`, tenantId, question, version),
		database.prepare("INSERT INTO question_quota_entries (id,tenant_id,counted_at) VALUES (?,?,?)").bind(`${tenantId}-quota`, tenantId, createdAt),
		database
			.prepare("INSERT INTO checkout_sessions (tenant_id,plan_id,attempt_id,url,expires_at) VALUES (?,?,?,?,?)")
			.bind(tenantId, "plan-test", `${tenantId}-attempt`, "https://checkout.stripe.test/session", "2099-01-01T00:00:00.000Z"),
	];
	if (subscription) {
		statements.push(
			database
				.prepare(
					"INSERT INTO subscriptions (stripe_subscription_id,tenant_id,plan_id,stripe_customer_id,status,cancel_at_period_end,current_period_end,ended_at,last_event_created,created_at,updated_at) VALUES (?,?,?,?,?,0,?,?,0,?,?)",
				)
				.bind(
					`sub_${tenantId}_${subscription.status}`,
					tenantId,
					"plan-test",
					`cus_${tenantId}`,
					subscription.status,
					subscription.endedAt ?? "2099-01-01T00:00:00.000Z",
					subscription.endedAt,
					createdAt,
					createdAt,
				),
		);
	}
	await database.batch(statements);
};

export const seededRowCounts = (hasSubscription: boolean): Record<string, number> => ({
	tenants: 1,
	users: 2,
	roles: 2,
	role_permissions: 1,
	user_roles: 1,
	organizations: 1,
	user_organizations: 1,
	user_viewable_organizations: 1,
	account_invitations: 1,
	sessions: 1,
	password_resets: 1,
	tenant_two_factor_policies: 1,
	tenant_sso_configurations: 1,
	sso_transactions: 1,
	user_two_factors: 1,
	user_backup_codes: 1,
	second_factor_challenges: 1,
	audit_logs: 1,
	knowledge_sources: 1,
	knowledge_document_versions: 1,
	knowledge_document_search: 1,
	knowledge_questions: 1,
	knowledge_answer_citations: 1,
	question_quota_entries: 1,
	checkout_sessions: 1,
	subscriptions: hasSubscription ? 1 : 0,
});
