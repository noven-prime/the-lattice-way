/**
 * CLI commands for the framework primitives: LLM adapters, schedules,
 * connections, subscriptions and gates.
 *
 * These commands are intentionally thin — they operate on a registry resolved
 * by the application's CLI entrypoint. Apps wire the registry via a
 * setLatticeRegistryResolver() call before invoking the program.
 *
 * Example:
 *   import { setLatticeRegistryResolver } from '@the-lattice-way/cli';
 *   setLatticeRegistryResolver(async () => buildMyAppRegistry());
 */

import { Command } from 'commander';
import type { LatticeRegistry } from '@the-lattice-way/core';

type Resolver = () => Promise<LatticeRegistry> | LatticeRegistry;

let registryResolver: Resolver | null = null;

export function setLatticeRegistryResolver(resolver: Resolver): void {
  registryResolver = resolver;
}

async function resolveRegistry(): Promise<LatticeRegistry> {
  if (!registryResolver) {
    throw new Error(
      'No LatticeRegistry resolver configured. Call setLatticeRegistryResolver() from your CLI entrypoint.'
    );
  }
  return await registryResolver();
}

function printTable(headers: string[], rows: Array<Array<string | number | boolean>>): void {
  const header = headers.join('\t');
  // eslint-disable-next-line no-console
  console.log(header);
  // eslint-disable-next-line no-console
  console.log(headers.map(() => '---').join('\t'));
  for (const r of rows) {
    // eslint-disable-next-line no-console
    console.log(r.map((v) => String(v)).join('\t'));
  }
}

/**
 * Top-level commands for the framework primitives:
 * `llm`, `schedules`, `connections`, `subs` and `gates`.
 */
export function primitivesCommands(): Command[] {
  const commands: Command[] = [];

  // LLM adapters
  const llm = new Command('llm').description('LLM router introspection');
  llm
    .command('adapters')
    .description('List registered LLM adapters')
    .action(async () => {
      const registry = await resolveRegistry();
      const adapters = registry.llm?.listAdapters() ?? [];
      if (!adapters.length) {
        // eslint-disable-next-line no-console
        console.log('(no LLM router configured)');
        return;
      }
      printTable(
        ['id', 'displayName', 'tools', 'caching', 'vision', 'maxContext'],
        adapters.map((a) => [
          a.id,
          a.displayName,
          a.capabilities.supportsTools,
          a.capabilities.supportsPromptCaching,
          a.capabilities.supportsVision,
          a.capabilities.maxContextTokens,
        ])
      );
    });
  commands.push(llm);

  // Schedules
  const schedules = new Command('schedules').description('Schedule runner introspection');
  schedules
    .command('list')
    .description('List registered schedules')
    .action(async () => {
      const registry = await resolveRegistry();
      const list = registry.schedules?.listSchedules() ?? [];
      if (!list.length) {
        // eslint-disable-next-line no-console
        console.log('(no schedules registered)');
        return;
      }
      printTable(
        ['id', 'capability', 'cron', 'scope', 'enabled'],
        list.map((s) => [s.scheduleId, s.capabilityId, s.cron, s.scope, s.enabled])
      );
    });
  schedules
    .command('fire <scheduleId>')
    .description('Force-fire a schedule across all its scopes')
    .action(async (scheduleId: string) => {
      const registry = await resolveRegistry();
      if (!registry.schedules) {
        // eslint-disable-next-line no-console
        console.log('(no schedule runner configured)');
        return;
      }
      await registry.schedules.fire(scheduleId);
      // eslint-disable-next-line no-console
      console.log(`fired schedule "${scheduleId}"`);
    });
  commands.push(schedules);

  // Connections
  const connections = new Command('connections').description('Connection manager introspection');
  connections
    .command('list <userId> <type>')
    .description('List connections for a user + type')
    .action(async (userId: string, type: string) => {
      const registry = await resolveRegistry();
      if (!registry.connections) {
        // eslint-disable-next-line no-console
        console.log('(no connections configured)');
        return;
      }
      const conns = await registry.connections.list(userId, type);
      printTable(
        ['id', 'providerId', 'environment', 'status', 'isDefault', 'label'],
        conns.map((c) => [
          c.id,
          c.providerId,
          c.environment ?? '',
          c.status,
          c.isDefault,
          c.label ?? '',
        ])
      );
    });
  commands.push(connections);

  // Subscriptions
  const subs = new Command('subs').description('Subscription bus introspection');
  subs
    .command('list')
    .description('List active subscriptions')
    .option('-c, --capability <id>')
    .option('-s, --subscriber <id>')
    .action(async (opts: { capability?: string; subscriber?: string }) => {
      const registry = await resolveRegistry();
      if (!registry.subscriptions) {
        // eslint-disable-next-line no-console
        console.log('(no subscription bus configured)');
        return;
      }
      const list = await registry.subscriptions.list({
        capabilityId: opts.capability,
        subscriberId: opts.subscriber,
      });
      printTable(
        ['id', 'subscriberId', 'capabilityId', 'target', 'delivery', 'fireCount'],
        list.map((s) => [
          s.id,
          s.subscriberId,
          s.capabilityId,
          s.target,
          s.delivery.mode,
          s.fireCount,
        ])
      );
    });
  commands.push(subs);

  // Gates
  const gates = new Command('gates').description('Gate registry introspection');
  gates
    .command('list')
    .description('List registered gates')
    .action(async () => {
      const registry = await resolveRegistry();
      const list = registry.gates.list();
      if (!list.length) {
        // eslint-disable-next-line no-console
        console.log('(no gates registered)');
        return;
      }
      // eslint-disable-next-line no-console
      for (const g of list) console.log(g.id);
    });
  commands.push(gates);

  return commands;
}
