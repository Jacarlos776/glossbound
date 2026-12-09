import { LitElement, html, css } from 'lit';

import { tokens } from '../styles/tokens';
import { sendToBackground } from '../../lib/messages';
import type { GlossaryEntry } from '../../types';
import '../components/term-card';
import '../components/skeleton';

export class GlossaryView extends LitElement {
  static styles = [
    tokens,
    css`
      .section {
        padding: 8px 14px;
      }

      .filter-row {
        display: flex;
        gap: 6px;
      }
      .filter-row select {
        flex: 1;
      }

      .glossary-list {
        padding: 4px 14px 14px;
        max-height: 360px;
        overflow-y: auto;
      }

      .empty-state {
        padding: 30px 14px;
        text-align: center;
        color: var(--color-text-muted);
        font-size: var(--text-sm);
      }
      .empty-state-icon {
        font-size: 32px;
        margin-bottom: 8px;
        opacity: 0.5;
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
      .btn-sm {
        padding: 3px 8px;
        font-size: var(--text-xs);
      }
    `,
  ];

  static properties = {
    novelId: { type: String },
    entries: { state: true },
    loading: { state: true },
    _search: { state: true },
    _statusFilter: { state: true },
    _categoryFilter: { state: true },
  };

  novelId: string | null = null;
  entries: GlossaryEntry[] = [];
  loading = true;
  _search = '';
  _statusFilter = '';
  _categoryFilter = '';

  connectedCallback() {
    super.connectedCallback();
    this._load();
  }

  async _load() {
    if (!this.novelId) return;
    this.loading = true;
    try {
      const data = await sendToBackground({
        type: 'GET_GLOSSARY',
        novelId: this.novelId,
        filters: {
          search: this._search,
          status: this._statusFilter,
          category: this._categoryFilter,
        },
      });
      this.entries = data.entries || [];
    } catch (err) {
      this._toast((err as Error).message, 'error');
    }
    this.loading = false;
  }

  async _onApproveAll() {
    if (!this.novelId) return;
    try {
      const result = await sendToBackground({ type: 'APPROVE_ALL', novelId: this.novelId });
      this._toast(`Approved ${result.approved} terms`, 'success');
      await this._load();
    } catch (err) {
      this._toast((err as Error).message, 'error');
    }
  }

  async _onApproveTerm(e: CustomEvent) {
    if (!this.novelId) return;
    try {
      await sendToBackground({
        type: 'UPDATE_TERM',
        novelId: this.novelId,
        termId: e.detail as string,
        updates: { status: 'active' },
      });
      await this._load();
    } catch (err) {
      this._toast((err as Error).message, 'error');
    }
  }

  async _onSaveTerm(e: CustomEvent) {
    if (!this.novelId) return;
    try {
      const { termId, name, description } = e.detail as {
        termId: string;
        name: string;
        description: string;
      };
      await sendToBackground({
        type: 'UPDATE_TERM',
        novelId: this.novelId,
        termId,
        updates: { name, description },
      });
      await this._load();
    } catch (err) {
      this._toast((err as Error).message, 'error');
    }
  }

  async _onDeleteTerm(e: CustomEvent) {
    if (!this.novelId) return;
    try {
      await sendToBackground({
        type: 'DELETE_TERM',
        novelId: this.novelId,
        termId: e.detail as string,
      });
      await this._load();
    } catch (err) {
      this._toast((err as Error).message, 'error');
    }
  }

  _toast(message: string, type: 'success' | 'error' | 'info') {
    this.dispatchEvent(
      new CustomEvent('toast', { detail: { message, type }, bubbles: true, composed: true }),
    );
  }

  async _onSearchInput(e: Event) {
    this._search = (e.target as HTMLInputElement).value;
    await this._load();
  }

  async _onFilterChange(e: Event) {
    const target = e.target as HTMLSelectElement;
    if (target.id === 'filter-status') this._statusFilter = target.value;
    if (target.id === 'filter-category') this._categoryFilter = target.value;
    await this._load();
  }

  render() {
    return html`
      <div class="section">
        <input
          class="input"
          type="text"
          placeholder="Search terms..."
          .value=${this._search}
          @input=${this._onSearchInput}
        />
      </div>

      <div class="section filter-row">
        <select class="input" id="filter-status" @change=${this._onFilterChange}>
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="active">Active</option>
        </select>
        <select class="input" id="filter-category" @change=${this._onFilterChange}>
          <option value="">All categories</option>
          <option value="character">Character</option>
          <option value="technique">Technique</option>
          <option value="realm">Realm</option>
          <option value="location">Location</option>
          <option value="item">Item</option>
          <option value="faction">Faction</option>
          <option value="event">Event</option>
          <option value="concept">Concept</option>
        </select>
      </div>

      <div class="section" style="display:flex;gap:6px;">
        <button class="btn btn-sm" @click=${this._onApproveAll}>Approve All Pending</button>
      </div>

      <div class="glossary-list">
        ${this.loading ? html`<xt-skeleton></xt-skeleton>` : ''}
        ${
          !this.loading && this.entries.length === 0
            ? html`
                <div class="empty-state">
                  <div class="empty-state-icon">&#128218;</div>
                  <div>No terms yet. Translate a chapter first.</div>
                </div>
              `
            : ''
        }
        ${this.entries.map(
          (e) => html`
            <xt-term-card
              .entry=${e}
              @approve-term=${this._onApproveTerm}
              @save-term=${this._onSaveTerm}
              @delete-term=${this._onDeleteTerm}
            ></xt-term-card>
          `,
        )}
      </div>
    `;
  }
}

customElements.define('xt-glossary-view', GlossaryView);
