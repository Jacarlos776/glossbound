import { useEffect, useState } from 'react';

import { describeCall, groupDebugCalls, type DebugEntry } from '../../lib/debug-log';
import { debugLogItem } from '../../lib/settings';

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Every model call and error recorded while debug mode is on, newest first. */
export default function DebugView(props: { onBack: () => void }) {
  const [log, setLog] = useState<DebugEntry[] | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void debugLogItem.getValue().then(setLog);
    // Updates live while a chapter translates with the popup open.
    return debugLogItem.watch((v) => setLog(v ?? []));
  }, []);

  const copy = async () => {
    await navigator.clipboard.writeText(JSON.stringify(log ?? [], null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const calls = groupDebugCalls(log ?? []);
  return (
    <div>
      <div className="top">
        <h1>
          <button className="back" onClick={props.onBack} aria-label="Back to Settings">
            <span className="muted" style={{ fontWeight: 400 }}>
              &lsaquo;&nbsp;
            </span>
            Debug log
          </button>
        </h1>
        <span className="muted" style={{ fontSize: 12 }}>
          {calls.length} {calls.length === 1 ? 'entry' : 'entries'}
        </span>
      </div>

      <div className="actions">
        <button className="link" disabled={!calls.length} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy all'}
        </button>
        <button
          className="link danger"
          disabled={!calls.length}
          onClick={() => void debugLogItem.setValue([])}
        >
          Clear
        </button>
      </div>

      {log === null && <div className="empty">Loading…</div>}
      {log !== null && calls.length === 0 && (
        <div className="empty">
          Nothing yet. Translate a chapter and each model call shows here.
        </div>
      )}

      {calls.map((c) => (
        <details key={c.callId} className={`dbg dbg-${c.phase}`}>
          <summary>
            <span className="dbg-time">{time(c.events[0]!.at)}</span>
            <span className="dbg-what">{describeCall(c)}</span>
          </summary>
          {c.events.map((e, i) => (
            <div key={i} className="dbg-event">
              <div className="dbg-head">
                {time(e.at)} · {e.phase}
                {'status' in e && e.status !== undefined && ` · HTTP ${e.status}`}
                {'promptChars' in e &&
                  e.promptChars !== undefined &&
                  ` · prompt ${e.promptChars.toLocaleString()} chars`}
                {'usage' in e &&
                  e.usage &&
                  ` · tokens ${e.usage.inTokens ?? '?'} in / ${e.usage.outTokens ?? '?'} out`}
                {'finishReason' in e && e.finishReason && ` · ${e.finishReason}`}
              </div>
              {e.message && (
                <pre className={e.phase === 'error' ? 'dbg-msg' : undefined}>{e.message}</pre>
              )}
              {'raw' in e && e.raw && <pre className="dbg-raw">{e.raw}</pre>}
            </div>
          ))}
        </details>
      ))}
    </div>
  );
}
