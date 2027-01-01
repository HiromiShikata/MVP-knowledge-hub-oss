# MVP-knowledge-hub-oss

MVP-knowledge-hub-oss is the server of a SaaS that manages organizational knowledge and answers questions within the scope of each user's permissions.

## Setup

Install Node.js 22 or later, then run `npm ci`. The `prepare` script that runs after `npm ci` sets `.githooks` as the Git hooks path.

Apply the migrations to the local D1 database, then start the Worker.

```sh
wrangler d1 migrations apply mvp-knowledge-hub --local
wrangler dev
```

## Tests

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration
```

## Structure

`domain` holds the entities, policies, and use cases. `adapter` implements the D1 repositories and the REST endpoints. The REST endpoints are in `src/adapter/endpoint/rest`, and the API contract is in `src/contract`.

## Deployment

Two workflows deploy the Worker. Both call `.github/workflows/deploy-worker.yml`, which runs in the GitHub environment named by the caller.

- `Deploy staging` (`deploy-staging.yml`) starts only from a manual dispatch and deploys to the environment `staging`.
- `Deploy production` (`deploy-production.yml`) starts only from a manual dispatch. Its input `confirmation` must be typed exactly as `production`. Any other value, including an empty one, stops the run before the deploy job starts. The deploy job then runs in the environment `production`. The production run works only from the `main` branch and needs `PAID_ACCESS_GATE` set to `enabled` in the production environment.

Each deployment runs these steps in order: check that every required name below has a value, render the Wrangler configuration into `.deploy/` (not committed), apply the D1 migrations with `--remote`, set the Worker secrets, deploy the Worker, and check that `WORKER_HEALTH_URL` reports the commit being deployed (`GITHUB_SHA`). A missing name stops the run before any Cloudflare command runs and names the missing input.

Set these in each GitHub environment (`staging` and `production`). Keep the values of `staging` and `production` separate.

Variables (Settings > Environments > Variables):

- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID.
- `WORKER_NAME`: the Worker name.
- `D1_DATABASE_NAME`: the D1 database name.
- `D1_DATABASE_ID`: the D1 database ID.
- `PUBLIC_APP_URL`: the public URL of the application.
- `WORKER_HEALTH_URL`: the full URL of the health endpoint (`/api/health`) of the deployed Worker.
- `MAIL_SENDER_ADDRESS`: the sender address of outgoing email.
- `OPERATOR_EMAIL_ADDRESS`: the address that receives operator error notifications.
- `PAID_ACCESS_GATE`, `PASSWORD_RESET_ENABLED`, `CONTRACT_END_ENABLED` (optional): feature switches. A blank value leaves the code default.

Secrets (Settings > Environments > Secrets):

- `CLOUDFLARE_API_TOKEN` (required): the API token used by Wrangler.
- `SECRET_ENCRYPTION_KEY` (required): the key that encrypts stored secrets. It is set on the Worker as a secret.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (optional): set on the Worker when present.

The API token needs these permissions on the account:

- Account > Workers Scripts > Edit: deploy the Worker, set its secrets, and its cron trigger.
- Account > D1 > Edit: apply the migrations.
- Account > Account Settings > Read: resolve the account.

The Worker also binds Workers AI and Email sending. Check Cloudflare's current permission list for those products before the first run, and add any permission it names.

The production environment should require a reviewer before the deploy job runs.

## License

MIT License (see `LICENSE`).
