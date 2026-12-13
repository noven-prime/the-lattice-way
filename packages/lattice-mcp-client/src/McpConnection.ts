/**
 * MCP Connection
 *
 * Manages the lifecycle of a single connection to an external MCP server.
 *
 * Lifecycle:
 * 1. Connect (transport negotiation)
 * 2. Discover (tools/list)
 * 3. Register (wrap as Lattice actions, register with ActionRegistry)
 * 4. Monitor (health checks, reconnection)
 * 5. Disconnect (cleanup, unregister actions)
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import type { LatticeRuntime, ActionDefinition, AccessRequirement } from '@the-lattice-way/core';
import type {
  McpConnectionConfig,
  McpConnectionState,
  McpConnectionStatus,
} from './types.js';
import { CircuitBreaker } from './CircuitBreaker.js';
import { HealthMonitor } from './HealthMonitor.js';
import { createClientTransport } from './TransportFactory.js';
import { wrapToolAsAction, shouldIncludeTool } from './McpToolAdapter.js';

/**
 * The capability ID prefix for MCP connections.
 * External tools are registered under `mcp:{connectionId}`.
 */
const MCP_CAPABILITY_PREFIX = 'mcp';

export class McpConnection {
  private client: Client;
  private circuitBreaker: CircuitBreaker;
  private healthMonitor: HealthMonitor;
  private _state: McpConnectionState = 'disconnected';
  private _toolCount = 0;
  private _lastConnectedAt?: number;
  private _lastError?: string;
  private reconnectAttempts = 0;
  private reconnectTimer?: ReturnType<typeof setTimeout>;

  readonly capabilityId: string;

  constructor(
    private readonly config: McpConnectionConfig,
    private readonly runtime: LatticeRuntime,
    private readonly defaultAccess?: AccessRequirement,
  ) {
    this.capabilityId = `${MCP_CAPABILITY_PREFIX}:${config.id}`;

    this.client = new Client(
      { name: `lattice-client-${config.id}`, version: '1.0.0' },
      { capabilities: {} },
    );

    this.circuitBreaker = new CircuitBreaker(config.circuitBreaker);
    this.healthMonitor = new HealthMonitor(config.healthCheckIntervalMs);
  }

  get id(): string {
    return this.config.id;
  }

  get state(): McpConnectionState {
    return this._state;
  }

  /**
   * Get current connection status
   */
  getStatus(): McpConnectionStatus {
    return {
      id: this.config.id,
      name: this.config.name,
      state: this._state,
      toolCount: this._toolCount,
      lastConnectedAt: this._lastConnectedAt,
      lastError: this._lastError,
      circuitBreakerState: this.circuitBreaker.state,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  /**
   * Establish connection and discover tools
   */
  async connect(): Promise<void> {
    if (this._state === 'connected') return;

    this._state = 'connecting';

    try {
      const transport = await createClientTransport(this.config.transport);
      await this.client.connect(transport);

      this._state = 'connected';
      this._lastConnectedAt = Date.now();
      this.reconnectAttempts = 0;
      this.circuitBreaker.reset();

      this.emitEvent('mcp-client:connection_established', {
        connectionId: this.config.id,
      });

      // Discover and register tools
      await this.discoverTools();

      // Subscribe to tool list changes
      this.client.setNotificationHandler(
        ToolListChangedNotificationSchema,
        async () => {
          await this.rediscoverTools();
        },
      );

      // Start health monitoring
      this.healthMonitor.start(this.client, this.circuitBreaker, (error) => {
        this._lastError = error.message;
        this.emitEvent('mcp-client:health_check_failed', {
          connectionId: this.config.id,
          error: error.message,
        });

        if (this.circuitBreaker.state === 'open') {
          this.handleConnectionLost();
        }
      });
    } catch (error) {
      this._state = 'failed';
      this._lastError = error instanceof Error ? error.message : 'Connection failed';

      this.emitEvent('mcp-client:connection_failed', {
        connectionId: this.config.id,
        error: this._lastError,
      });

      if (this.config.autoReconnect !== false) {
        this.scheduleReconnect();
      }

      throw error;
    }
  }

  /**
   * Discover tools from the MCP server and register as Lattice actions
   */
  private async discoverTools(): Promise<void> {
    const response = await this.client.listTools();

    // Unregister previous actions
    this.unregisterActions();

    const actions: ActionDefinition<unknown, unknown>[] = [];

    for (const tool of response.tools) {
      if (!shouldIncludeTool(tool.name, this.config.toolFilter)) continue;

      const action = wrapToolAsAction(
        tool,
        this.client,
        this.config,
        this.circuitBreaker,
        this.defaultAccess,
      );

      actions.push(action);
    }

    // Register with ActionRegistry
    if (actions.length > 0) {
      this.runtime.getActionRegistry().register(this.capabilityId, actions);
    }

    this._toolCount = actions.length;

    this.emitEvent('mcp-client:tools_discovered', {
      connectionId: this.config.id,
      toolCount: actions.length,
      tools: actions.map((a) => a.id),
    });
  }

  /**
   * Re-discover tools (called on tool list change notification)
   */
  private async rediscoverTools(): Promise<void> {
    this.emitEvent('mcp-client:tools_refreshing', {
      connectionId: this.config.id,
    });
    await this.discoverTools();
  }

  /**
   * Unregister all actions from the ActionRegistry
   */
  private unregisterActions(): void {
    this.runtime.getActionRegistry().unregister(this.capabilityId);
    this._toolCount = 0;
  }

  /**
   * Handle connection loss — trigger reconnect if configured
   */
  private handleConnectionLost(): void {
    if (this._state === 'reconnecting') return;

    this._state = 'reconnecting';
    this.unregisterActions();

    this.emitEvent('mcp-client:connection_lost', {
      connectionId: this.config.id,
      error: this._lastError,
    });

    if (this.config.autoReconnect !== false) {
      this.scheduleReconnect();
    }
  }

  /**
   * Schedule a reconnection attempt with exponential backoff
   */
  private scheduleReconnect(): void {
    const maxAttempts = this.config.maxReconnectAttempts ?? Infinity;
    if (this.reconnectAttempts >= maxAttempts) {
      this._state = 'failed';
      this.emitEvent('mcp-client:reconnect_exhausted', {
        connectionId: this.config.id,
        attempts: this.reconnectAttempts,
      });
      return;
    }

    const baseMs = this.config.reconnectBackoffMs ?? 1000;
    const delay = Math.min(baseMs * Math.pow(2, this.reconnectAttempts), 60_000);
    this.reconnectAttempts++;

    this.reconnectTimer = setTimeout(async () => {
      try {
        // Create a fresh client for reconnection
        this.client = new Client(
          { name: `lattice-client-${this.config.id}`, version: '1.0.0' },
          { capabilities: {} },
        );

        await this.connect();

        this.emitEvent('mcp-client:connection_reconnected', {
          connectionId: this.config.id,
          attempts: this.reconnectAttempts,
        });
      } catch {
        // connect() will schedule another reconnect if configured
      }
    }, delay);
  }

  /**
   * Disconnect from the MCP server
   */
  async disconnect(): Promise<void> {
    this.healthMonitor.stop();

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }

    this.unregisterActions();

    try {
      await this.client.close();
    } catch {
      // Ignore close errors
    }

    this._state = 'disconnected';

    this.emitEvent('mcp-client:disconnected', {
      connectionId: this.config.id,
    });
  }

  /**
   * Clean up all resources
   */
  dispose(): void {
    this.healthMonitor.dispose();
    this.circuitBreaker.dispose();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
  }

  /**
   * Emit an event on the Lattice EventBus
   */
  private emitEvent(event: string, payload: Record<string, unknown>): void {
    try {
      this.runtime.getEventBus().emit({
        capability: 'mcp-client',
        event,
        payload,
        scope: { type: 'system', id: 'mcp-client' },
        timestamp: Date.now(),
      });
    } catch {
      // EventBus may not have mcp-client registered — fail silently
    }
  }
}
