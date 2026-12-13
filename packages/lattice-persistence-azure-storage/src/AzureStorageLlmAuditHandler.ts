/**
 * Azure Table Storage-backed LLM audit handler.
 *
 * Writes each call as a row in a dedicated table. PartitionKey is the date
 * (YYYY-MM-DD) so time-range queries are efficient; RowKey is a reverse
 * timestamp for newest-first scans.
 */

import { TableClient } from '@azure/data-tables';
import type {
  LlmAuditHandler,
  LlmCallAuditEntry,
} from '@the-lattice-way/core';

export interface AzureStorageLlmAuditHandlerOptions {
  connectionString: string;
  /** Default: 'latticellmcalls'. */
  tableName?: string;
}

function reverseTicks(date: Date): string {
  // Newest-first RowKey. 16-digit reverse timestamp.
  const max = 9_999_999_999_999_999n;
  const ts = BigInt(date.getTime()) * 10_000n;
  return (max - ts).toString().padStart(16, '0');
}

export class AzureStorageLlmAuditHandler implements LlmAuditHandler {
  private readonly table: TableClient;
  private tableEnsured = false;

  constructor(opts: AzureStorageLlmAuditHandlerOptions) {
    this.table = TableClient.fromConnectionString(
      opts.connectionString,
      opts.tableName ?? 'latticellmcalls'
    );
  }

  private async ensureTable(): Promise<void> {
    if (this.tableEnsured) return;
    await this.table.createTable();
    this.tableEnsured = true;
  }

  async record(entry: LlmCallAuditEntry): Promise<void> {
    await this.ensureTable();
    const partitionKey = entry.createdAt.toISOString().slice(0, 10);
    const rowKey = `${reverseTicks(entry.createdAt)}-${Math.random().toString(36).slice(2, 8)}`;
    await this.table.createEntity({
      partitionKey,
      rowKey,
      traceId: entry.traceId ?? '',
      capabilityId: entry.capabilityId ?? '',
      actionId: entry.actionId ?? '',
      userId: entry.userId ?? '',
      scopeType: entry.scopeType ?? '',
      scopeId: entry.scopeId ?? '',
      adapter: entry.adapter,
      model: entry.model,
      tier: entry.tier ?? '',
      systemPromptHash: entry.systemPromptHash ?? '',
      messageCount: entry.messageCount,
      toolCount: entry.toolCount,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      cacheReadTokens: entry.cacheReadTokens,
      cacheCreationTokens: entry.cacheCreationTokens,
      latencyMs: entry.latencyMs,
      stopReason: entry.stopReason,
      toolCalls: entry.toolCalls ? JSON.stringify(entry.toolCalls) : '',
      error: entry.error ?? '',
      createdAt: entry.createdAt,
    });
  }
}
