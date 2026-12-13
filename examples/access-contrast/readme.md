# Access Contrast Example

Shows the difference between an explicitly public action and one that falls under default-deny. The `ActionRegistry` is built with `defaultDeny: true`, so an action with no `access` policy is refused with `403 ACCESS_DENIED`, while `access: { public: true }` is allowed.

## Run

From the repository root (the `start` script runs TypeScript directly, so it needs Node 22.6 or later):

```bash
pnpm install
pnpm build
pnpm --filter @the-lattice-way/example-access-contrast start
```

## Try it

```bash
# Succeeds
curl -X POST http://localhost:3001/api/notes/createPublicNote \
  -H 'content-type: application/json' \
  -d '{"text":"hello"}'

# Rejected (no access policy)
curl -X POST http://localhost:3001/api/notes/createPrivateNote \
  -H 'content-type: application/json' \
  -d '{"text":"secret"}'
```
