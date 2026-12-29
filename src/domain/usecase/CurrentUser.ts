import type { Actor } from "../entity/Actor";
import type { Tenant } from "../entity/Tenant";
import type { User } from "../entity/User";

export type CurrentUser = { user: User; actor: Actor; tenant: Tenant | null };
