import { createLatticeMcpServer } from "@the-lattice-way/service-mcp-adapter";
import { createApp } from "./app.ts";
import { createTaskActions } from "./capability.ts";

const { runtime, registry, executor } = createApp(createTaskActions());

// Serves each action as an MCP tool over stdio, so an MCP client can launch this file.
const server = createLatticeMcpServer({
  registry,
  executor,
  runtime,
  serverName: "lattice-tasks-example",
  transport: "stdio",
});

await server.start();
// stdout carries the MCP protocol, so log to stderr only.
console.error(`MCP tasks example ready with tools: ${server.getToolNames().join(", ")}`);
