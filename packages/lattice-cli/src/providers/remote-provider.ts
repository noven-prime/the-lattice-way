/**
 * Remote Provider
 *
 * Remote API-based configuration provider for CLI operations.
 */

export interface RemoteProviderConfig {
  /**
   * API base URL
   */
  baseUrl: string;

  /**
   * Authentication token
   */
  token?: string;

  /**
   * Timeout in milliseconds
   */
  timeout?: number;
}

/**
 * Remote configuration provider
 */
export class RemoteProvider {
  private baseUrl: string;
  private token?: string;
  private timeout: number;

  constructor(config: RemoteProviderConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, '');
    this.token = config.token;
    this.timeout = config.timeout ?? 30000;
  }

  /**
   * Make authenticated request
   */
  private async request<T>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      if (!response.ok) {
        const error = await response.text();
        throw new Error(`API error: ${response.status} ${error}`);
      }

      return response.json() as Promise<T>;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Get configuration
   */
  async getConfig(scope?: string): Promise<Record<string, unknown>> {
    const path = scope
      ? `/api/lattice/config?scope=${encodeURIComponent(scope)}`
      : '/api/lattice/config';
    return this.request<Record<string, unknown>>('GET', path);
  }

  /**
   * Set configuration
   */
  async setConfig(
    key: string,
    value: unknown,
    scope?: string
  ): Promise<void> {
    await this.request('POST', '/api/lattice/config', {
      key,
      value,
      scope,
    });
  }

  /**
   * List capabilities
   */
  async listCapabilities(): Promise<Array<{ id: string; name: string; enabled: boolean }>> {
    return this.request('GET', '/api/lattice/capabilities');
  }

  /**
   * Set capability enabled state
   */
  async setCapabilityEnabled(
    capabilityId: string,
    enabled: boolean,
    scope?: string
  ): Promise<void> {
    await this.request('POST', `/api/lattice/capabilities/${encodeURIComponent(capabilityId)}/enabled`, {
      enabled,
      scope,
    });
  }

  /**
   * Get audit log
   */
  async getAuditLog(params?: {
    entityType?: string;
    entityId?: string;
    limit?: number;
    offset?: number;
  }): Promise<Array<{ timestamp: string; action: string; user: string }>> {
    const query = new URLSearchParams();
    if (params?.entityType) query.set('entityType', params.entityType);
    if (params?.entityId) query.set('entityId', params.entityId);
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));

    const path = query.toString()
      ? `/api/lattice/audit?${query.toString()}`
      : '/api/lattice/audit';
    return this.request('GET', path);
  }
}
