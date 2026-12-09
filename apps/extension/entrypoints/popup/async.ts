export const LOAD_TIMEOUT_MS = 8000;
/** Runs are long-lived (sequential batches); the popup must out-wait them. */
export const RUN_TIMEOUT_MS = 300_000;

/**
 * No await in popup load paths may pend forever (see P1 hardening).
 * Anything slow becomes an error state with retry, never a silent spinner.
 */
export function withTimeout<T>(
  promise: Promise<T>,
  label: string,
  ms: number = LOAD_TIMEOUT_MS,
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms),
    ),
  ]);
}
