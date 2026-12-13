# Contributing

Thank you for considering a contribution to The Lattice Way.

## Development

Prerequisites: Node >= 22, pnpm >= 9.

```bash
pnpm install
pnpm build
pnpm test
```

## Making changes

- Prefer small, focused pull requests.
- For contract-level or architectural changes, add or update an Architecture Decision Record under `docs/adr/`. See `docs/adr/readme.md` for the record shape.
- Keep the AI implementation guide and developer guide in mind when adding capabilities or surfaces.
- All packages are versioned in lockstep. Do not bump individual package versions independently.

## Pull requests

- Describe the change and the problem it solves.
- Include tests where practical.
- Ensure `pnpm build` and `pnpm test` pass.

## Code of conduct

This project follows the [Contributor Covenant](./code-of-conduct.md).
