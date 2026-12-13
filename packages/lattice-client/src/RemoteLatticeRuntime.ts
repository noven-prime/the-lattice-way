/**
 * RemoteLatticeRuntime
 *
 * A {@link LatticeRuntimeLike} implementation whose methods proxy over HTTP to a
 * server-side `LatticeRuntime` exposed by a plane API. This lets a browser app
 * use the `@the-lattice-way/react` hooks (`useAction`, `useAvailableActions`,
 * `useActionState`, …) unchanged, even though the real runtime — capabilities,
 * data access, secrets — lives on the server.
 *
 * Design:
 *  - `initialize()` fetches the access-filtered **action catalog** once and caches
 *    it, so the synchronous list getters (`getAvailableActions` /
 *    `getAIToolsForCurrentMount`) can serve it.
 *  - `executeAction()` always hits the **live** server, so dispatch is never stale
 *    and the server remains the authoritative access decision (it re-derives the
 *    user from the bearer token; the `user` context is not trusted over the wire).
 *  - Auth is injected via `getToken` / `onUnauthorized` — this class knows nothing
 *    about any particular identity provider.
 */

import type {
  LatticeRuntimeLike,
  CapabilityManifest,
  RegisterCapabilityOptions,
  ExecuteActionRequest,
  ActionExecutionResult,
  RegisteredAction,
  AITool,
  RuntimeUserContext,
  RuntimeEvent,
  RuntimeEventCallback,
  Unsubscribe,
} from '@the-lattice-way/core';

/** An HTTP route that dispatches a single action. */
export interface ActionRoute {
  method: 'GET' | 'POST';
  path: string;
}

/** Shape returned by the action-catalog endpoint. */
export interface ActionCatalogResponse {
  actions: RegisteredAction[];
  aiTools: AITool[];
}

export interface RemoteLatticeRuntimeConfig {
  /**
   * Base URL of the plane API, without a trailing slash. Use `""` for same-origin
   * (e.g. a Vite dev proxy) or the API origin in production.
   */
  baseUrl?: string;

  /**
   * Returns the current bearer token (e.g. a JWT from your auth provider), or a falsy value when
   * signed out. May be sync or async; it is called fresh on every request so a
   * silently-refreshed token is always picked up.
   */
  getToken: () => string | null | undefined | Promise<string | null | undefined>;

  /**
   * Called when the server responds `401`, so the host can clear its session and
   * redirect to sign-in.
   */
  onUnauthorized?: () => void;

  /**
   * Path of the action-catalog endpoint (GET). Defaults to `"/api/v1/_actions"`.
   * Also the base for the default dispatch route.
   */
  catalogPath?: string;

  /**
   * Maps an `actionId` (`"capability:action"`) to the HTTP route that dispatches
   * it. Defaults to `POST {catalogPath}/{capability}/{action}`.
   */
  resolveActionRoute?: (actionId: string, readOnly: boolean) => ActionRoute;

  /**
   * Extracts the success payload from a 2xx response body. Defaults to the identity
   * (the body *is* the unwrapped action result).
   */
  parseSuccess?: (response: Response, body: unknown) => unknown;

  /**
   * Extracts `{ code, message }` from a non-2xx response body. Defaults to the
   * error envelope `{ error: { code, message } }`.
   */
  parseError?: (response: Response, body: unknown) => { code: string; message: string };

  /** Optional `fetch` implementation (defaults to the global `fetch`). */
  fetchImpl?: typeof fetch;
}

const DEFAULT_CATALOG_PATH = '/api/v1/_actions';

export class RemoteLatticeRuntime implements LatticeRuntimeLike {
  private readonly baseUrl: string;
  private readonly catalogPath: string;
  private readonly getToken: RemoteLatticeRuntimeConfig['getToken'];
  private readonly onUnauthorized?: () => void;
  private readonly resolveRoute: (actionId: string, readOnly: boolean) => ActionRoute;
  private readonly parseSuccess: (response: Response, body: unknown) => unknown;
  private readonly parseError: (response: Response, body: unknown) => { code: string; message: string };
  private readonly fetchImpl: typeof fetch;

  private readonly subscribers = new Set<RuntimeEventCallback>();
  private actions: RegisteredAction[] = [];
  private aiTools: AITool[] = [];
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  constructor(config: RemoteLatticeRuntimeConfig) {
    this.baseUrl = config.baseUrl ?? '';
    this.catalogPath = config.catalogPath ?? DEFAULT_CATALOG_PATH;
    this.getToken = config.getToken;
    this.onUnauthorized = config.onUnauthorized;
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.resolveRoute =
      config.resolveActionRoute ??
      ((actionId) => ({
        method: 'POST',
        path: `${this.catalogPath}/${actionId.split(':').join('/')}`,
      }));
    this.parseSuccess = config.parseSuccess ?? ((_res, body) => body);
    this.parseError =
      config.parseError ??
      ((res, body) => {
        const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
        return {
          code: err?.code ?? `HTTP_${res.status}`,
          message: err?.message ?? res.statusText ?? 'Request failed',
        };
      });
  }

  /** Fetch and cache the access-filtered action catalog. Idempotent. */
  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      try {
        const res = await this.request('GET', this.catalogPath);
        if (res.ok) {
          const body = (await this.readBody(res)) as Partial<ActionCatalogResponse> | null;
          this.actions = (body?.actions ?? []) as RegisteredAction[];
          this.aiTools = (body?.aiTools ?? []) as AITool[];
        } else if (res.status === 401) {
          this.onUnauthorized?.();
        }
      } catch {
        // A network failure during catalog load is non-fatal: the provider still
        // renders, the listing UI is just empty, and executeAction() still works
        // against the live server.
      } finally {
        this.initialized = true;
        this.notify({ type: 'initialized' });
      }
    })();
    return this.initPromise;
  }

  /** No-op: capabilities live and register on the server. */
  registerCapability(_manifest: CapabilityManifest, _options?: RegisterCapabilityOptions): void {
    // intentionally empty
  }

  /** No-op: the surface is enforced server-side from the bearer token. */
  setSurface(_surfaceId: string): void {
    // intentionally empty
  }

  /** No-op: the experience is enforced server-side from the bearer token. */
  setExperience(_experienceId: string): void {
    // intentionally empty
  }

  subscribe(callback: RuntimeEventCallback): Unsubscribe {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }

  async executeAction<TResult = unknown>(
    request: ExecuteActionRequest,
  ): Promise<ActionExecutionResult<TResult>> {
    const start = Date.now();
    const route = this.resolveRoute(request.actionId, this.isReadOnly(request.actionId));

    let result: ActionExecutionResult<TResult>;
    try {
      const res = await this.request(
        route.method,
        route.path,
        route.method === 'GET' ? undefined : request.params,
      );
      const body = await this.readBody(res);
      if (res.ok) {
        result = {
          success: true,
          result: this.parseSuccess(res, body) as TResult,
          duration: Date.now() - start,
        };
      } else {
        if (res.status === 401) this.onUnauthorized?.();
        result = { success: false, error: this.parseError(res, body), duration: Date.now() - start };
      }
    } catch (e) {
      result = {
        success: false,
        error: { code: 'NETWORK_ERROR', message: e instanceof Error ? e.message : String(e) },
        duration: Date.now() - start,
      };
    }

    this.notify({
      type: 'action_executed',
      actionId: request.actionId,
      success: result.success,
      duration: result.duration,
    });
    if (!result.success && result.error) {
      this.notify({
        type: 'error',
        code: result.error.code,
        message: result.error.message,
        details: result.error.details,
      });
    }
    return result;
  }

  getAvailableActions(_userContext: RuntimeUserContext): RegisteredAction[] {
    return this.actions;
  }

  getAIToolsForCurrentMount(_userContext: RuntimeUserContext): AITool[] {
    return this.aiTools;
  }

  /** The cached action catalog (access-filtered server-side at load time). */
  getCatalog(): ActionCatalogResponse {
    return { actions: this.actions, aiTools: this.aiTools };
  }

  // --- internals ---

  private isReadOnly(actionId: string): boolean {
    const found = this.actions.find(
      (a) => `${a.capabilityId}:${a.id}` === actionId || a.id === actionId,
    );
    return (found?.ai as { readOnly?: boolean } | undefined)?.readOnly === true;
  }

  private async request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Response> {
    const token = await this.getToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    return this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  private async readBody(res: Response): Promise<unknown> {
    const text = await res.text();
    if (!text) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  private notify(event: RuntimeEvent): void {
    for (const cb of this.subscribers) {
      try {
        cb(event);
      } catch {
        // a subscriber error must not break dispatch
      }
    }
  }
}
