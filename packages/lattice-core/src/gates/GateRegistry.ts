import type { Gate, GateContext } from './types.js';
import { GateError } from './types.js';

export class GateRegistry {
  private readonly gates = new Map<string, Gate>();

  register(gate: Gate): void {
    if (this.gates.has(gate.id)) {
      throw new Error(`Gate "${gate.id}" is already registered`);
    }
    this.gates.set(gate.id, gate);
  }

  unregister(id: string): void {
    this.gates.delete(id);
  }

  get(id: string): Gate | null {
    return this.gates.get(id) ?? null;
  }

  list(): Gate[] {
    return Array.from(this.gates.values());
  }

  /**
   * Evaluate all listed gates in order. Throws the first `GateError` encountered.
   * Unknown gate IDs throw a standardized error before any evaluation runs.
   */
  async runGates(gateIds: string[], ctx: GateContext): Promise<void> {
    if (!gateIds.length) return;

    // Validate all gate IDs up-front so a typo doesn't let earlier gates pass.
    for (const id of gateIds) {
      if (!this.gates.has(id)) {
        throw new GateError(
          `Unknown gate "${id}"`,
          id,
          'GATE_NOT_REGISTERED'
        );
      }
    }

    for (const id of gateIds) {
      const gate = this.gates.get(id)!;
      try {
        await gate.evaluate(ctx);
      } catch (err) {
        if (err instanceof GateError) throw err;
        // Wrap non-GateError throws so callers get a consistent shape.
        throw new GateError(
          err instanceof Error ? err.message : String(err),
          id,
          'GATE_INTERNAL_ERROR',
          err
        );
      }
    }
  }
}
