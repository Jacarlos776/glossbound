import { useEffect, useState } from 'react';
import { DEFAULT_MODEL, MAX_BATCH_CHARS, listModels } from '@glossbound/core';

import {
  apiKeyItem,
  BAKED_API_KEY,
  BATCH_OPTIONS,
  batchSizeItem,
  type BatchSetting,
} from '../../lib/settings';

import { withTimeout } from './async';
import { CLOSE } from './icons';

export default function SettingsView(props: { onBack: () => void }) {
  const [key, setKey] = useState('');
  const [batch, setBatch] = useState<BatchSetting>(8);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void Promise.all([apiKeyItem.getValue(), batchSizeItem.getValue()]).then(([k, b]) => {
      setKey(k);
      setBatch(b);
    });
  }, []);

  const save = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const trimmed = key.trim();
      if (trimmed) {
        // Checks the key with a free model-list call before saving it.
        await withTimeout(listModels(trimmed), 'Checking the key', 15_000);
      }
      await apiKeyItem.setValue(trimmed);
      await batchSizeItem.setValue(batch);
      setStatus({ kind: 'ok', text: 'Saved.' });
    } catch (err) {
      setStatus({ kind: 'error', text: (err as Error).message });
    }
    setBusy(false);
  };

  return (
    <div>
      <div className="top">
        <h1>
          <button className="back" onClick={props.onBack} aria-label="Back">
            <span className="muted" style={{ fontWeight: 400 }}>
              &lsaquo;&nbsp;
            </span>
            Settings
          </button>
        </h1>
        <button
          className="icon-btn"
          title="Back to translation"
          aria-label="Back to translation"
          onClick={props.onBack}
        >
          {CLOSE}
        </button>
      </div>

      <div className="sec">
        <label className="label" htmlFor="key">
          Gemini API key
        </label>
        <input
          id="key"
          className="field"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={BAKED_API_KEY ? 'Using the study key' : 'AIza…'}
        />
        <div className="note">
          {BAKED_API_KEY && !key.trim()
            ? 'This build includes a key for the usability study. You can paste your own instead.'
            : 'Stored only in this browser. Get a free key from Google AI Studio.'}
        </div>
      </div>

      <div className="sec tight">
        <label className="label" htmlFor="batch">
          Paragraphs per request
        </label>
        <select
          id="batch"
          className="field"
          value={String(batch)}
          onChange={(e) =>
            setBatch(e.target.value === 'chapter' ? 'chapter' : Number(e.target.value))
          }
        >
          {BATCH_OPTIONS.map((b) => (
            <option key={String(b)} value={String(b)}>
              {b === 'chapter' ? 'Whole chapter (recommended)' : `${b} paragraphs`}
            </option>
          ))}
        </select>
        <div className="note">
          Long chapters are split automatically so no request goes over{' '}
          {MAX_BATCH_CHARS.toLocaleString()} characters. Model: {DEFAULT_MODEL}
        </div>
      </div>

      <div className="sec tight">
        <button className="btn primary" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        {status && <div className={status.kind === 'error' ? 'error' : 'note'}>{status.text}</div>}
      </div>
    </div>
  );
}
