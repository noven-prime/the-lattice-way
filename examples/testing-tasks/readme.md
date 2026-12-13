# Testing Tasks Example

Shows how to test actions in-process with Vitest. The test calls the service executor directly, so there is no server, database or network.

## Run

From the repository root:

```bash
pnpm install
pnpm build
pnpm --filter @the-lattice-way/example-testing-tasks test
```

The test checks a successful create-and-list round trip and that the executor rejects a task without a title. The same actions are mounted unchanged on HTTP, CLI and MCP in the other examples. For tests that need the full capability registry with a stub LLM, see `createTestRegistry` in `@the-lattice-way/testing`.
