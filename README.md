# MVP-knowledge-hub-oss

MVP-knowledge-hub-oss is the server of a SaaS that manages organizational knowledge and answers questions within the scope of each user's permissions.

## Setup

Install Node.js 22 or later, then run `npm ci`. The `prepare` script that runs after `npm ci` sets `.githooks` as the Git hooks path.

Apply the migrations to the local D1 database, then start the Worker.

```sh
wrangler d1 migrations apply mvp-knowledge-hub --local
wrangler dev
```

To create a super administrator on the local database, run `npm run create:superadmin`.

## Tests

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration
```

## Structure

`domain` holds the entities, policies, and use cases. `adapter` implements the D1 repositories and the REST endpoints. The REST endpoints are in `src/adapter/endpoint/rest`, and the API contract is in `src/contract`.

## License

MIT License (see `LICENSE`).
