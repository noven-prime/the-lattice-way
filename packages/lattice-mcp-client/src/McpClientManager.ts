/**
 * MCP Client Manager
 *
 * Orchestrator that manages all MCP client connections for a Lattice runtime.
 * Creates connections from config, handles lifecycle, and provides status.
 */

import type { LatticeRuntime } from '@the-lattice-way/core';
import type {
  McpClientManagerConfig,
  McpConnectionConfig,
  McpConnectionStatus,
} from './types.js';
import { McpConnection } from './McpConnection.js';

export class McpClientManager {
  private connections = new Map<string, McpConnection>();
  private readonly runtime: LatticeRuntime;
  private readonly config: McpClientManagerConfig;

  constructor(runtime: LatticeRuntime, config: McpClientManagerConfig) {
    this.runtime = runtime;
    this.config = config;

    // Register mcp-client as an event source
    try {
      this.runtime.getEventBus().registerCapability('mcp-client');
    } catch {
      // May already be registered
    }

    // Create connection instances from config
    for (const connConfig of config.connections) {
      const connection = new McpConnection(connConfig, runtime, config.defaultAccess);
      this.connections.set(connConfig.id, connection);
    }
  }

  /**
   * Connect all configured MCP servers.
   * Connections are established in parallel. Individual failures
   * don't prevent other connections from starting.
   */
  async connectAll(): Promise<void> {
    const results = await Promise.allSettled(
      Array.from(this.connections.values()).map((conn) => conn.connect()),
    );

    const failures = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    if (failures.length > 0) {
      console.warn(
        `[McpClientManager] ${failures.length}/${results.length} connections failed to initialize:`,
        failures.map((f) => f.reason?.message ?? f.reason),
      );
    }
  }

  /**
   * Disconnect all MCP servers
   */
  async disconnectAll(): Promise<void> {
    await Promise.allSettled(
      Array.from(this.connections.values()).map((conn) => conn.disconnect()),
    );
  }

  /**
   * Connect a specific MCP server by ID
   */
  async connect(id: string): Promise<void> {
    const conn = this.connections.get(id);
    if (!conn) throw new Error(`Unknown MCP connection: ${id}`);
    await conn.connect();
  }

  /**
   * Disconnect a specific MCP server by ID
   */
  async disconnect(id: string): Promise<void> {
    const conn = this.connections.get(id);
    if (!conn) throw new Error(`Unknown MCP connection: ${id}`);
    await conn.disconnect();
  }

  /**
   * Add a new connection at runtime (not from initial config)
   */
  async addConnection(config: McpConnectionConfig): Promise<void> {
    if (this.connections.has(config.id)) {
      throw new Error(`MCP connection "${config.id}" already exists`);
    }

    const connection = new McpConnection(config, this.runtime, this.config.defaultAccess);
    this.connections.set(config.id, connection);

    if (this.config.autoConnect !== false) {
      await connection.connect();
    }
  }

  /**
   * Remove a connection
   */
  async removeConnection(id: string): Promise<void> {
    const conn = this.connections.get(id);
    if (!conn) return;

    await conn.disconnect();
    conn.dispose();
    this.connections.delete(id);
  }

  /**
   * Get a specific connection by ID
   */
  getConnection(id: string): McpConnection | undefined {
    return this.connections.get(id);
  }

  /**
   * Get all connections
   */
  getConnections(): McpConnection[] {
    return Array.from(this.connections.values());
  }

  /**
   * Get status of all connections
   */
  getStatus(): McpConnectionStatus[] {
    return Array.from(this.connections.values()).map((conn) => conn.getStatus());
  }

  /**
   * Get total number of external tools across all connections
   */
  getTotalToolCount(): number {
    return this.getStatus().reduce((sum, s) => sum + s.toolCount, 0);
  }

  /**
   * Clean up all connections and resources
   */
  async dispose(): Promise<void> {
    await this.disconnectAll();
    for (const conn of this.connections.values()) {
      conn.dispose();
    }
    this.connections.clear();
  }
}
