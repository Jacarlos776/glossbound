import { LitElement, html, css } from 'lit';

import { tokens } from '../styles/tokens';
import { sendToBackground } from '../../lib/messages';
import type { Novel } from '../../types';
import '../components/stat-badge';
import '../components/skeleton';

export class MainView extends LitElement {
  static styles = [
    tokens,
    css`
      .section {
        padding: 8px 14px;
      }

      .select-row {
        display: flex;
        gap: 4px;
      }
      .select-row select {
        flex: 1;
      }

      .stats-row {
        display: flex;
        gap: 8px;
        padding: 4px 14px 8px;
      }

      .checkbox-label {
        display: flex;
        align-items: center;
        gap: 8px;
        cursor: pointer;
        font-size: var(--text-md);
        color: var(--color-text);
      }
      .checkbox-label input {
        width: 16px;
        height: 16px;
        margin: 0;
      }

      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 6px 12px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        background: var(--color-surface);
        color: var(--color-text);
        cursor: pointer;
        font-size: var(--text-sm);
        font-family: inherit;
        transition: all var(--transition-fast);
      }
      .btn:hover {
        background: #f1f5f9;
      }
      .btn-primary {
        background: var(--color-primary);
        color: #fff;
        border-color: var(--color-primary);
      }
      .btn-primary:hover {
        background: var(--color-primary-hover);
      }
      .btn-primary:disabled {
        background: #93c5fd;
        border-color: #93c5fd;
        cursor: not-allowed;
      }
      .btn-sm {
        padding: 3px 8px;
        font-size: var(--text-xs);
      }
      .btn-full {
        width: 100%;
      }
      .btn-danger-text {
        background: none;
        border: none;
        color: var(--color-danger);
        cursor: pointer;
        font-size: var(--text-xs);
        font-family: inherit;
        padding: 3px 6px;
        border-radius: var(--radius-sm);
      }
      .btn-danger-text:hover {
        background: var(--color-danger-light);
      }

      .novel-create-row {
        display: flex;
        gap: 6px;
        margin-top: 6px;
      }
    `,
  ];

  static properties = {
    novels: { type: Array },
    currentNovelId: { type: String },
    termCount: { type: Number },
    pendingTerms: { type: Number },
    autoTranslate: { type: Boolean },
    translating: { state: true },
    loading: { state: true },
    navigateTo: { type: Function },
  };

  declare novels: Novel[];
  declare currentNovelId: string | null;
  declare termCount: number;
  declare pendingTerms: number;
  declare autoTranslate: boolean;
  declare translating: boolean;
  declare loading: boolean;
  declare navigateTo: (view: string) => void;

  constructor() {
    super();
    this.novels = [];
    this.currentNovelId = null;
    this.termCount = 0;
    this.pendingTerms = 0;
    this.autoTranslate = false;
    this.translating = false;
    this.loading = true;
  }

  connectedCallback() {
    super.connectedCallback();
    this._load();
  }

  async _load() {
    try {
      await Promise.all([this._loadNovels(), this._loadState()]);
    } catch {
      /* ignore */
    }
    this.loading = false;
  }

  async _loadNovels() {
    try {
      const data = await sendToBackground({ type: 'GET_NOVELS' });
      if (data.novels) this.novels = data.novels;
    } catch {
      /* ignore */
    }
  }

  async _loadState() {
    try {
      const state = await sendToBackground({ type: 'GET_STATE' });
      this.currentNovelId = state.currentNovel ?? null;
      this.autoTranslate = state.autoTranslate ?? false;

      if (state.novel) {
        this.termCount = state.novel.termCount || 0;
        this.pendingTerms = state.novel.pendingTerms || 0;
      }
    } catch {
      /* ignore */
    }
  }

  async _onNovelChange(e: Event) {
    const value = (e.target as HTMLSelectElement).value;
    this.currentNovelId = value || null;
    if (this.currentNovelId) {
      await sendToBackground({ type: 'SET_NOVEL', novelId: this.currentNovelId });
    }
    await this._loadState();
  }

  async _onAutoChange(e: Event) {
    const checked = (e.target as HTMLInputElement).checked;
    await sendToBackground({ type: 'TOGGLE_AUTO_TRANSLATE' });
    this.autoTranslate = checked;
  }

  async _onTranslate() {
    this.translating = true;
    try {
      const result = await sendToBackground({ type: 'TRANSLATE_PAGE' });
      if (result.error) {
        this._toast(result.error, 'error');
      } else {
        this._toast('Translating on page — see progress toolbar', 'success');
      }
    } catch (err) {
      this._toast((err as Error).message || 'Translation failed', 'error');
    }
    this.translating = false;
  }

  async _onCreateNovel() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      this._toast('No active tab', 'error');
      return;
    }

    let detected = '';
    try {
      const info = await chrome.tabs.sendMessage(tab.id!, { type: 'GET_PAGE_INFO' });
      detected = (info as { novelTitle?: string }).novelTitle || '';
    } catch {
      /* ignore */
    }
    if (!detected || detected === 'Unknown Novel') detected = '';

    const title = prompt('Enter novel name:', detected);
    if (!title || !title.trim()) return;

    try {
      const res = await sendToBackground({ type: 'CREATE_NOVEL', title: title.trim() });
      this.currentNovelId = res.novel!.id;
      this._toast('Created!', 'success');
      await this._loadNovels();
      await this._loadState();
    } catch (err) {
      this._toast((err as Error).message, 'error');
    }
  }

  async _onRename() {
    if (!this.currentNovelId) {
      this._toast('Select a novel first', 'error');
      return;
    }
    const current = this.novels.find((n) => n.id === this.currentNovelId);
    const newName = prompt('Rename novel to:', current?.title || '');
    if (!newName || !newName.trim()) return;

    try {
      await sendToBackground({
        type: 'RENAME_NOVEL',
        novelId: this.currentNovelId,
        title: newName.trim(),
      });
      this._toast(`Renamed to "${newName.trim()}"`, 'success');
      await this._loadNovels();
      await this._loadState();
    } catch (err) {
      this._toast((err as Error).message, 'error');
    }
  }

  async _onDeleteNovel() {
    if (!this.currentNovelId) {
      this._toast('Select a novel first', 'error');
      return;
    }
    const current = this.novels.find((n) => n.id === this.currentNovelId);
    const ok = confirm(
      `Delete "${current?.title || this.currentNovelId}" and all its glossary entries?`,
    );
    if (!ok) return;

    try {
      await sendToBackground({ type: 'DELETE_NOVEL', novelId: this.currentNovelId });
      this.currentNovelId = null;
      this._toast('Deleted', 'success');
      await this._loadNovels();
      await this._loadState();
    } catch (err) {
      this._toast((err as Error).message, 'error');
    }
  }

  _toast(message: string, type: 'success' | 'error' | 'info') {
    this.dispatchEvent(
      new CustomEvent('toast', { detail: { message, type }, bubbles: true, composed: true }),
    );
  }

  render() {
    return html`
      ${
        this.loading
          ? html`<div style="padding:14px;"><xt-skeleton></xt-skeleton></div>`
          : html`
              <div class="section">
                <div class="label">Novel</div>
                <div class="select-row">
                  <select
                    class="input"
                    .value=${this.currentNovelId || ''}
                    @change=${this._onNovelChange}
                  >
                    <option value="">-- Select a novel --</option>
                    ${this.novels.map(
                      (n) => html`
                        <option value=${n.id}>
                          ${n.title} (${n.termCount}
                          terms${n.pendingTerms ? ', ' + n.pendingTerms + ' pending' : ''})
                        </option>
                      `,
                    )}
                  </select>
                  <button class="btn btn-sm" @click=${this._onRename} title="Rename">
                    &#9998;
                  </button>
                  <button
                    class="btn-danger-text"
                    @click=${this._onDeleteNovel}
                    title="Delete novel"
                  >
                    &#10005;
                  </button>
                </div>
                <div class="novel-create-row">
                  <button class="btn btn-sm" @click=${this._onCreateNovel}>
                    + New from this page
                  </button>
                </div>
              </div>

              ${
                this.currentNovelId
                  ? html`
                      <div class="stats-row">
                        <xt-stat-badge
                          .termCount=${this.termCount}
                          .pendingCount=${this.pendingTerms}
                        ></xt-stat-badge>
                      </div>
                    `
                  : ''
              }

              <div class="section">
                <button
                  class="btn btn-primary btn-full"
                  ?disabled=${this.translating}
                  @click=${this._onTranslate}
                >
                  ${this.translating ? 'Translating...' : 'Translate This Page'}
                </button>
              </div>

              <div class="section">
                <label class="checkbox-label">
                  <input
                    type="checkbox"
                    .checked=${this.autoTranslate}
                    @change=${this._onAutoChange}
                  />
                  <span>Auto-translate next chapters</span>
                </label>
              </div>

              <div class="divider"></div>

              <div class="section">
                <button class="btn btn-full" @click=${() => this.navigateTo('settings')}>
                  Settings &#9881;
                </button>
              </div>

              <div class="section">
                <button class="btn btn-full" @click=${() => this.navigateTo('glossary')}>
                  Glossary Editor
                </button>
              </div>
            `
      }
    `;
  }
}

customElements.define('xt-main-view', MainView);
