import {
  LatticeRuntime,
  createServiceExecutor,
  createServiceRegistry,
  type ApiServiceAction,
  type RuntimeLogger,
} from "@the-lattice-way/core";

// Log to stderr so stdout stays clean for CLI output and the MCP stdio protocol.
const logger: RuntimeLogger = {
  debug: () => {},
  info: (message, data) => console.error(message, data ?? ""),
  warn: (message, data) => console.error(message, data ?? ""),
  error: (message, error) => console.error(message, error ?? ""),
};

/**
 * Wire actions into the three objects every surface adapter takes:
 * a runtime, a service registry and a service executor.
 */
export function createApp(actions: ApiServiceAction[]) {
  const runtime = new LatticeRuntime({
    logger,
    config: {
      app: { id: "tasks-example", version: "1.0.0" },
      scopes: { hierarchy: ["user"], relationships: {} },
      surfaces: {},
      experiences: {},
      capabilities: {},
    },
  });

  const registry = createServiceRegistry({ runtime });
  for (const action of actions) registry.registerAction(action);

  const executor = createServiceExecutor({ registry });

  return { runtime, registry, executor };
}
