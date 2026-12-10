import type { LlmTraceEvent } from '@glossbound/core';

/**
 * One debug-log line: an LLM call event, or a run-level error (step 'run')
 * such as a failed translation with its full message.
 */
export type DebugEntry =
  LlmTraceEvent | { at: string; callId: string; phase: 'error'; step: 'run'; message: string };

/** Entries kept; older ones drop off. */
export const DEBUG_LOG_CAP = 200;

/** Add an entry, keeping the newest `cap`. */
export function appendDebug(
  log: DebugEntry[],
  entry: DebugEntry,
  cap = DEBUG_LOG_CAP,
): DebugEntry[] {
  const next = [...log, entry];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

/** One call's events, newest call first, for the log view. */
export interface DebugCall {
  callId: string;
  events: DebugEntry[];
  /** The last event's phase: still running, done or failed. */
  phase: DebugEntry['phase'];
}

export function groupDebugCalls(log: DebugEntry[]): DebugCall[] {
  const byId = new Map<string, DebugEntry[]>();
  for (const e of log) {
    const list = byId.get(e.callId);
    if (list) list.push(e);
    else byId.set(e.callId, [e]);
  }
  return [...byId.entries()]
    .map(([callId, events]) => ({ callId, events, phase: events[events.length - 1]!.phase }))
    .reverse();
}

/** "gate · openrouter/free · 41.2 s · error" style summary of one call. */
export function describeCall(call: DebugCall): string {
  const first = call.events[0]!;
  const last = call.events[call.events.length - 1]!;
  if (first.step === 'run') return 'Run failed';
  const parts: string[] = [STEP_LABEL[first.step ?? ''] ?? 'Call'];
  if ('model' in first) parts.push(first.model);
  if ('latencyMs' in last && last.latencyMs !== undefined)
    parts.push(`${(last.latencyMs / 1000).toFixed(1)} s`);
  parts.push(
    call.phase === 'start' || call.phase === 'retry'
      ? 'waiting'
      : call.phase === 'ok'
        ? 'ok'
        : 'failed',
  );
  return parts.join(' · ');
}

const STEP_LABEL: Record<string, string> = {
  gate: 'Term search',
  translate: 'Translation',
  title: 'Novel title',
  extract: 'Extract',
};
