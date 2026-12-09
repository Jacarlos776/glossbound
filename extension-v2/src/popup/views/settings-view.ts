import { LitElement, html, css } from 'lit';

import { tokens } from '../styles/tokens';
import { sendToBackground } from '../../lib/messages';
import type { ProviderConfig, ProviderType, LocalSettings } from '../../types';
import { BUILTIN_PROVIDER_PRESETS } from '../../types';

const PROVIDER_LABELS: Record<string, string> = {
  'opencode-go': 'OpenCode Go (paid DeepSeek)',
  openrouter: 'OpenRouter (free DeepSeek)',
  openai: 'OpenAI',
  groq: 'Groq',
  gemini: 'Google Gemini',
};

const PROVIDER_ORDER = ['opencode-go', 'openrouter', 'openai', 'groq', 'gemini'];

export class SettingsView extends LitElement {
  static styles = [
    tokens,
    css`
      .section {
        padding: 8px 14px;
      }

      .provider-card {
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-lg);
        padding: 12px;
        margin-bottom: 8px;
        transition: border-color var(--transition-fast);
      }
      .provider-card.active {
        border-color: var(--color-primary);
        box-shadow: 0 0 0 1px var(--color-primary);
      }

      .provider-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;
      }
      .provider-name {
        font-weight: 600;
        font-size: var(--text-md);
        color: var(--color-text);
      }

      .radio-circle {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 2px solid var(--color-border);
        flex-shrink: 0;
        cursor: pointer;
      }
      .provider-card.active .radio-circle {
        border-color: var(--color-primary);
        background: var(--color-primary);
        box-shadow: inset 0 0 0 3px #fff;
      }

      .field-row {
        margin-bottom: 8px;
      }
      .field-row:last-child {
        margin-bottom: 0;
      }

      .field-label {
        font-size: var(--text-xs);
        font-weight: 600;
        color: var(--color-text-secondary);
        margin-bottom: 3px;
      }

      .provider-fields {
        display: none;
      }
      .provider-card.active .provider-fields {
        display: block;
      }

      .toggle-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-lg);
        margin: 8px 14px;
      }
      .toggle-label {
        font-size: var(--text-sm);
        color: var(--color-text);
      }
      .toggle-switch {
        position: relative;
        width: 40px;
        height: 22px;
        flex-shrink: 0;
      }
      .toggle-switch input {
        opacity: 0;
        width: 0;
        height: 0;
      }
      .toggle-slider {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        background: var(--color-border);
        border-radius: 22px;
        cursor: pointer;
        transition: background var(--transition-fast);
      }
      .toggle-slider::before {
        content: '';
        position: absolute;
        width: 18px;
        height: 18px;
        left: 2px;
        top: 2px;
        background: #fff;
        border-radius: 50%;
        transition: transform var(--transition-fast);
      }
      input:checked + .toggle-slider {
        background: var(--color-primary);
      }
      input:checked + .toggle-slider::before {
        transform: translateX(18px);
      }

      .status-badge {
        display: inline-block;
        padding: 2px 8px;
        border-radius: var(--radius-sm);
        font-size: var(--text-xs);
        font-weight: 500;
      }
      .status-badge.local {
        background: var(--color-success-light);
        color: var(--color-success-text);
      }
      .status-badge.none {
        background: #f1f5f9;
        color: var(--color-text-muted);
      }

      .info-banner {
        margin: 8px 14px;
        padding: 8px 12px;
        background: var(--color-primary-light);
        border: 1px solid #bfdbfe;
        border-radius: var(--radius-md);
        font-size: var(--text-xs);
        color: var(--color-primary-text);
        line-height: 1.4;
      }

      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 7px 14px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        background: var(--color-surface);
        color: var(--color-text);
        cursor: pointer;
        font-size: var(--text-base);
        font-family: inherit;
        transition: all var(--transition-fast);
      }
      .btn-primary {
        background: var(--color-primary);
        color: #fff;
        border-color: var(--color-primary);
      }
      .btn-primary:hover {
        background: var(--color-primary-hover);
      }
      .btn-full {
        width: 100%;
      }

      .linked-novel {
        padding: 6px 14px;
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        text-align: center;
      }
    `,
  ];

  static properties = {
    _settings: { state: true },
    _loading: { state: true },
    _saving: { state: true },
    _localStatus: { state: true },
  };

  _settings: LocalSettings = {
    providers: {},
    activeProvider: 'opencode-go',
  };
  _loading = true;
  _saving = false;
  _localStatus: 'local' | 'none' = 'none';
  _currentNovel: string | null = null;

  connectedCallback() {
    super.connectedCallback();
    this._load();
  }

  async _load() {
    this._loading = true;

    try {
      const state = await sendToBackground({ type: 'GET_STATE' });
      this._currentNovel = state.currentNovel ?? null;
    } catch {
      /* ignore */
    }

    try {
      const data = await sendToBackground({ type: 'GET_PROVIDER_SETTINGS' });
      if (data.providerSettings) {
        this._settings = {
          ...this._settings,
          ...(data.providerSettings as unknown as LocalSettings),
        };
      }
    } catch {
      /* ignore */
    }

    try {
      await sendToBackground({ type: 'CHECK_LOCAL_LLM_STATUS' });
      const hasAnyKeys = Object.values(this._settings.providers).some((p) => p.apiKey);
      this._localStatus = hasAnyKeys ? 'local' : 'none';
    } catch {
      /* ignore */
    }

    this._loading = false;
  }

  _selectProvider(id: string) {
    if (this._settings.activeProvider === id) return;

    this._settings = {
      ...this._settings,
      activeProvider: id,
      providers: { ...this._settings.providers },
    };

    if (!this._settings.providers[id]) {
      const preset = BUILTIN_PROVIDER_PRESETS[id];
      if (preset) {
        this._settings.providers[id] = { ...preset };
      } else {
        this._settings.providers[id] = {
          type: 'openai-compat',
          apiKey: '',
          model: '',
          baseUrl: '',
        };
      }
    }

    this.requestUpdate();
  }

  _updateField(providerId: string, field: keyof ProviderConfig, value: string) {
    this._settings = {
      ...this._settings,
      providers: {
        ...this._settings.providers,
        [providerId]: {
          ...this._settings.providers[providerId],
          [field]: value,
        },
      },
    };
    this.requestUpdate();
  }

  async _onSave() {
    this._saving = true;

    try {
      const activeId = this._settings.activeProvider;
      const config = this._settings.providers[activeId];
      if (!config?.apiKey) {
        this._toast('Enter an API key for the active provider', 'error');
        this._saving = false;
        return;
      }

      await sendToBackground({
        type: 'SET_PROVIDER_CONFIG',
        providerId: activeId,
        config: {
          apiKey: config.apiKey,
          model: config.model,
          type: config.type,
          baseUrl: config.baseUrl,
        },
      });

      await sendToBackground({
        type: 'SET_ACTIVE_PROVIDER',
        providerId: activeId,
      });

      this._toast('Settings saved', 'success');
    } catch (err) {
      this._toast((err as Error).message, 'error');
    }

    this._saving = false;
  }

  async _onClearKeys() {
    this._settings = {
      ...this._settings,
      providers: {
        ...this._settings.providers,
        [this._settings.activeProvider]: {
          ...this._settings.providers[this._settings.activeProvider],
          apiKey: '',
        },
      },
    };
    this._localStatus = 'none';

    await sendToBackground({
      type: 'SET_PROVIDER_CONFIG',
      providerId: this._settings.activeProvider,
      config: {
        apiKey: '',
        model: this._settings.providers[this._settings.activeProvider]?.model || '',
        type: this._settings.providers[this._settings.activeProvider]?.type || 'openai-compat',
        baseUrl: this._settings.providers[this._settings.activeProvider]?.baseUrl || '',
      },
    });

    this._toast('API key cleared', 'info');
  }

  _toast(message: string, type: 'success' | 'error' | 'info') {
    this.dispatchEvent(
      new CustomEvent('toast', {
        detail: { message, type },
        bubbles: true,
        composed: true,
      }),
    );
  }

  render() {
    const activeConfig = this._settings.providers[this._settings.activeProvider];

    return html`
      <div class="section" style="display:flex;align-items:center;justify-content:space-between;">
        <div class="label" style="margin:0;">Translation Backend</div>
        <span class="status-badge ${this._localStatus}">
          ${this._localStatus === 'local' ? 'Configured' : 'Not configured'}
        </span>
      </div>

      ${
        this._localStatus === 'none'
          ? html`
              <div class="info-banner">
                No API keys configured. Add a key below to enable translation.
              </div>
            `
          : ''
      }
      ${PROVIDER_ORDER.map((id) => {
        const config = this._settings.providers[id] ||
          BUILTIN_PROVIDER_PRESETS[id] || {
            type: 'openai-compat' as ProviderType,
            apiKey: '',
            model: '',
            baseUrl: '',
          };
        const isActive = this._settings.activeProvider === id;
        const label = PROVIDER_LABELS[id] || id;
        const showBaseUrl = config.type === 'openai-compat';

        return html`
          <div class="provider-card ${isActive ? 'active' : ''}">
            <div class="provider-header" @click=${() => this._selectProvider(id)}>
              <span class="provider-name">${label}</span>
              <span class="radio-circle"></span>
            </div>

            <div class="provider-fields">
              <div class="field-row">
                <div class="field-label">API Key</div>
                <input
                  class="input"
                  type="password"
                  .value=${config.apiKey || ''}
                  @input=${(e: Event) =>
                    this._updateField(id, 'apiKey', (e.target as HTMLInputElement).value)}
                  placeholder="${id === 'opencode-go' ? 'oc-go-...' : id === 'openrouter' ? 'sk-or-v1-...' : id === 'gemini' ? 'AIza...' : 'sk-...'}"
                />
              </div>

              <div class="field-row">
                <div class="field-label">Model</div>
                <input
                  class="input"
                  type="text"
                  .value=${config.model || ''}
                  @input=${(e: Event) =>
                    this._updateField(id, 'model', (e.target as HTMLInputElement).value)}
                  placeholder="${
                    id === 'opencode-go'
                      ? 'deepseek-v4-pro'
                      : id === 'openrouter'
                        ? 'deepseek/deepseek-v4-flash-free'
                        : id === 'gemini'
                          ? 'gemini-2.5-flash'
                          : 'gpt-4o-mini'
                  }"
                />
              </div>

              ${
                showBaseUrl
                  ? html`
                      <div class="field-row">
                        <div class="field-label">Base URL</div>
                        <input
                          class="input"
                          type="text"
                          .value=${config.baseUrl || ''}
                          @input=${(e: Event) =>
                            this._updateField(id, 'baseUrl', (e.target as HTMLInputElement).value)}
                          placeholder="${
                            id === 'openrouter'
                              ? 'https://openrouter.ai/api/v1'
                              : 'https://api.openai.com/v1'
                          }"
                        />
                      </div>
                    `
                  : ''
              }
            </div>
          </div>
        `;
      })}

      <div class="linked-novel">
        ${
          this._currentNovel
            ? `Linked novel: ${this._currentNovel}`
            : 'No novel linked. Create one on the main view.'
        }
      </div>

      <div class="section" style="display:flex;gap:8px;">
        <button
          class="btn btn-primary btn-full"
          ?disabled=${this._saving || !activeConfig?.apiKey}
          @click=${this._onSave}
        >
          ${this._saving ? 'Saving...' : 'Save'}
        </button>
      </div>

      ${
        activeConfig?.apiKey
          ? html`
              <div class="section" style="padding-top:0;">
                <button class="btn btn-full" @click=${this._onClearKeys}>Clear Key</button>
              </div>
            `
          : ''
      }
    `;
  }
}

customElements.define('xt-settings-view', SettingsView);
