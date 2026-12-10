import type { LlmTraceEvent } from '@glossbound/core';
import { describe, expect, it } from 'vitest';

import { appendDebug, describeCall, groupDebugCalls, type DebugEntry } from './debug-log';

const ev = (callId: string, phase: LlmTraceEvent['phase'], extra: Partial<LlmTraceEvent> = {}) =>
  ({
    at: '2026-12-10T00:00:00.000Z',
    callId,
    phase,
    step: 'gate',
    provider: 'OpenRouter',
    model: 'openrouter/free',
    ...extra,
  }) as LlmTraceEvent;

describe('appendDebug', () => {
  it('keeps only the newest entries', () => {
    let log: DebugEntry[] = [];
    for (let i = 0; i < 5; i++) log = appendDebug(log, ev(`c${i}`, 'start'), 3);
    expect(log.map((e) => e.callId)).toEqual(['c2', 'c3', 'c4']);
  });
});

describe('groupDebugCalls', () => {
  it('groups events per call, newest call first, and describes them', () => {
    const calls = groupDebugCalls([
      ev('a', 'start'),
      ev('a', 'error', { latencyMs: 120_000, message: 'did not answer' }),
      ev('b', 'start', { step: 'translate' }),
    ]);
    expect(calls.map((c) => [c.callId, c.phase])).toEqual([
      ['b', 'start'],
      ['a', 'error'],
    ]);
    expect(describeCall(calls[0]!)).toBe('Translation · openrouter/free · waiting');
    expect(describeCall(calls[1]!)).toBe('Term search · openrouter/free · 120.0 s · failed');
  });

  it('describes a run-level error', () => {
    const [call] = groupDebugCalls([
      { at: 'x', callId: 'r', phase: 'error', step: 'run', message: 'boom' },
    ]);
    expect(describeCall(call!)).toBe('Run failed');
  });
});
