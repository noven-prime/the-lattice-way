# CLI Tasks Example

The same task actions, exposed as commands through the CLI adapter.

## Run

From the repository root (the `start` script runs TypeScript directly, so it needs Node 22.6 or later):

```bash
pnpm install
pnpm build
pnpm --filter @the-lattice-way/example-cli-tasks start                                  # list commands
pnpm --filter @the-lattice-way/example-cli-tasks start tasks:createTask --title "Buy milk"
pnpm --filter @the-lattice-way/example-cli-tasks start tasks:listTasks --format json
```

Each action id becomes a command: `tasks.createTask` becomes `tasks:createTask`. Named flags map to action parameters. Tasks live in memory, so each run starts with an empty list.
