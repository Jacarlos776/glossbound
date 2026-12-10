import { useEffect, useState } from 'react';
import {
  MAX_BATCH_CHARS,
  PROVIDERS,
  checkProviderSettings,
  listProviderModels,
  providerPreset,
  type ProviderId,
  type ProviderSettings,
} from '@glossbound/core';

import {
  originPattern,
  resolveProviderSettings,
  type SavedProviders,
} from '../../lib/llm-settings';
import {
  apiKeyItem,
  BAKED_API_KEY,
  BATCH_OPTIONS,
  batchSizeItem,
  debugItem,
  providerItem,
  providersItem,
  type BatchSetting,
} from '../../lib/settings';

import { withTimeout } from './async';
import { CLOSE } from './icons';

type Status = { kind: 'ok' | 'error'; text: string } | null;

/**
 * Ask Chrome for permission to reach the provider's server. Must run first
 * in a click handler: Chrome only shows the prompt during a user gesture.
 */
async function allowServer(id: ProviderId, settings: ProviderSettings): Promise<void> {
  const pattern = originPattern(id, settings);
  if (!pattern) return;
  const granted = await chrome.permissions.request({ origins: [pattern] });
  if (!granted) {
    throw new Error(`Glossbound needs permission to reach ${pattern.replace('/*', '')}.`);
  }
}

export default function SettingsView(props: { onBack: () => void; onOpenDebug: () => void }) {
  const [provider, setProvider] = useState<ProviderId>('gemini');
  const [saved, setSaved] = useState<SavedProviders>({});
  const [legacyKey, setLegacyKey] = useState('');
  const [form, setForm] = useState<ProviderSettings>({ apiKey: '', model: '', baseUrl: '' });
  const [models, setModels] = useState<string[]>([]);
  const [batch, setBatch] = useState<BatchSetting>(8);
  const [status, setStatus] = useState<Status>(null);
  const [busy, setBusy] = useState(false);
  const [debug, setDebug] = useState(false);

  useEffect(() => {
    void Promise.all([
      providerItem.getValue(),
      providersItem.getValue(),
      apiKeyItem.getValue(),
      batchSizeItem.getValue(),
      debugItem.getValue(),
    ]).then(([id, s, legacy, b, d]) => {
      setDebug(d);
      setProvider(id);
      setSaved(s);
      setLegacyKey(legacy);
      // The form shows the reader's own key only, never the baked one.
      setForm(resolveProviderSettings(id, s, legacy, ''));
      setBatch(b);
    });
  }, []);

  const preset = providerPreset(provider);
  /** The baked study key stands in for an empty Gemini key. */
  const effective = (): ProviderSettings => ({
    ...form,
    apiKey: form.apiKey.trim() || (provider === 'gemini' ? BAKED_API_KEY : ''),
  });

  const switchTo = (id: ProviderId) => {
    // Keep what was typed for the old provider until Save, then load the new one's.
    setSaved((s) => ({ ...s, [provider]: form }));
    setProvider(id);
    setForm(resolveProviderSettings(id, { ...saved, [provider]: form }, legacyKey, ''));
    setModels([]);
    setStatus(null);
  };

  const loadModels = async () => {
    setStatus(null);
    try {
      await allowServer(provider, effective());
      setBusy(true);
      const ids = await withTimeout(
        listProviderModels(provider, effective()),
        'Loading models',
        15_000,
      );
      setModels(ids);
      setStatus({
        kind: 'ok',
        text: ids.length
          ? `${ids.length} models found. Pick one in the Model box.`
          : 'This server does not list its models. Type the model name.',
      });
    } catch (err) {
      setStatus({ kind: 'error', text: (err as Error).message });
    }
    setBusy(false);
  };

  const save = async () => {
    setStatus(null);
    try {
      await allowServer(provider, effective());
      setBusy(true);
      const missing = checkProviderSettings(provider, effective());
      if (missing) throw new Error(missing);
      // A free model-list call checks the key and the address before saving.
      const ids = await withTimeout(
        listProviderModels(provider, effective()),
        'Checking the settings',
        15_000,
      );
      const model = form.model.trim();
      if (ids.length > 0 && !ids.includes(model)) {
        setModels(ids);
        throw new Error(`${preset.name} has no model named "${model}". Pick one from the list.`);
      }
      const entry: ProviderSettings = {
        apiKey: form.apiKey.trim(),
        model,
        ...(provider === 'custom' ? { baseUrl: (form.baseUrl ?? '').trim() } : {}),
      };
      const next = { ...saved, [provider]: entry };
      await providersItem.setValue(next);
      await providerItem.setValue(provider);
      await batchSizeItem.setValue(batch);
      setSaved(next);
      setStatus({ kind: 'ok', text: `Saved. Translating with ${preset.name}, ${model}.` });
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
        <label className="label" htmlFor="provider">
          Translation service
        </label>
        <select
          id="provider"
          className="field"
          value={provider}
          onChange={(e) => switchTo(e.target.value as ProviderId)}
        >
          {PROVIDERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <div className="note">{preset.help}</div>

        {provider === 'custom' && (
          <>
            <div className="gap" />
            <label className="label" htmlFor="base">
              Server address
            </label>
            <input
              id="base"
              className="field"
              value={form.baseUrl ?? ''}
              onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
              placeholder="http://localhost:1234/v1"
              spellCheck={false}
            />
          </>
        )}

        <div className="gap" />
        <label className="label" htmlFor="key">
          API key{preset.needsKey ? '' : ' (optional)'}
        </label>
        <input
          id="key"
          className="field"
          type="password"
          autoComplete="off"
          value={form.apiKey}
          onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
          placeholder={
            provider === 'gemini' && BAKED_API_KEY
              ? 'Using the study key'
              : preset.needsKey
                ? 'Paste your key'
                : 'Not needed for most local servers'
          }
        />
        <div className="note">Stored only in this browser.</div>

        <div className="gap" />
        <div className="label-row">
          <label className="label" htmlFor="model">
            Model
          </label>
          <button className="link" disabled={busy} onClick={() => void loadModels()}>
            Load models
          </button>
        </div>
        <input
          id="model"
          className="field"
          list="model-list"
          value={form.model}
          onChange={(e) => setForm({ ...form, model: e.target.value })}
          placeholder={models.length ? 'Pick or type a model' : 'Type a model, or load the list'}
          spellCheck={false}
        />
        <datalist id="model-list">
          {models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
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
          {MAX_BATCH_CHARS.toLocaleString()} characters.
          {provider === 'ollama' &&
            ' Local models with a small context window may need 8 or 16 paragraphs.'}
        </div>
      </div>

      <div className="sec tight">
        <label className="check">
          <input
            type="checkbox"
            checked={debug}
            onChange={(e) => {
              // Saved at once, and kept across extension reloads.
              setDebug(e.target.checked);
              void debugItem.setValue(e.target.checked);
            }}
          />
          Debug mode
        </label>
        <div className="note">
          Records every model call: how long it took, what came back and any error.{' '}
          <button className="link" onClick={props.onOpenDebug}>
            View debug log
          </button>
        </div>
      </div>

      <div className="sec tight">
        <button className="btn primary" disabled={busy} onClick={() => void save()}>
          {busy ? 'Checking…' : 'Save'}
        </button>
        {status && <div className={status.kind === 'error' ? 'error' : 'note'}>{status.text}</div>}
      </div>
    </div>
  );
}
