#!/usr/bin/env node
import { createLatticeCli, parseArgs } from "@the-lattice-way/service-cli-adapter";
import { createApp } from "./app.ts";
import { createTaskActions } from "./capability.ts";

const { runtime, registry, executor } = createApp(createTaskActions());
const cli = createLatticeCli({ registry, executor, runtime });

// Each action becomes a command: tasks.createTask -> tasks:createTask
const { command, args, options } = parseArgs(process.argv.slice(2));

if (!command) {
  console.log(cli.getHelp());
} else {
  const result = await cli.execute(command, args, options);
  process.exitCode = result.exitCode ?? (result.success ? 0 : 1);
}
