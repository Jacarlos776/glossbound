import { LitElement, html, css } from 'lit';

import { tokens } from '../styles/tokens';
import type { GlossaryEntry } from '../../types';

export class XtTermCard extends LitElement {
  static styles = [
    tokens,
    css`
      :host {
        display: block;
      }
      .card {
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-lg);
        padding: 12px;
        margin-bottom: 6px;
        transition: box-shadow var(--transition-fast);
      }
      .card:hover {
        box-shadow: var(--shadow-sm);
      }
      .card.pending {
        border-left: 3px solid var(--color-warning);
      }

      .card-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
      }
      .name {
        font-weight: 600;
        font-size: var(--text-md);
        color: var(--color-text);
      }
      .chinese {
        font-size: 14px;
        color: var(--color-text-secondary);
        margin-left: 6px;
      }
      .meta {
        display: flex;
        gap: 6px;
        margin-top: 6px;
      }
      .badge {
        padding: 1px 6px;
        border-radius: 3px;
        font-size: var(--text-xs);
        font-weight: 500;
      }
      .badge.category {
        background: #e0e7ff;
        color: #4338ca;
      }
      .badge.pending {
        background: var(--color-warning-light);
        color: var(--color-warning-text);
      }
      .badge.active {
        background: var(--color-success-light);
        color: var(--color-success-text);
      }

      .description {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin-top: 6px;
        line-height: 1.5;
        max-height: 44px;
        overflow: hidden;
      }
      .description.expanded {
        max-height: none;
      }

      .alts {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        margin-top: 4px;
      }

      .actions {
        display: flex;
        gap: 6px;
        margin-top: 10px;
      }

      .edit-row {
        display: none;
        margin-top: 10px;
      }
      .edit-row.open {
        display: block;
      }

      .edit-row input,
      .edit-row textarea {
        width: 100%;
        padding: 6px 8px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        font-size: var(--text-sm);
        font-family: inherit;
        margin-bottom: 6px;
        box-sizing: border-box;
      }
      .edit-row textarea {
        min-height: 60px;
        resize: vertical;
      }
      .edit-row input:focus,
      .edit-row textarea:focus {
        outline: none;
        border-color: var(--color-primary);
      }
      .edit-row .edit-actions {
        display: flex;
        gap: 6px;
      }

      .toggle-link {
        font-size: var(--text-xs);
        color: var(--color-primary);
        cursor: pointer;
        text-decoration: none;
        margin-left: 4px;
      }
      .toggle-link:hover {
        text-decoration: underline;
      }

      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 4px 10px;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-sm);
        background: var(--color-surface);
        color: var(--color-text);
        cursor: pointer;
        font-size: var(--text-xs);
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
      .btn-danger {
        color: var(--color-danger);
        border-color: var(--color-danger);
      }
      .btn-danger:hover {
        background: var(--color-danger-light);
      }
    `,
  ];

  static properties = {
    entry: { type: Object },
    _editing: { state: true },
    _expanded: { state: true },
  };

  entry: GlossaryEntry | null = null;
  _editing = false;
  _expanded = false;

  render() {
    if (!this.entry) return html``;
    const e = this.entry;
    const isPending = e.status === 'pending';
    const hasLongDesc = e.description && e.description.length > 100;

    return html`
      <div class="card ${isPending ? 'pending' : ''}">
        <div class="card-header">
          <div>
            <span class="name">${this._esc(e.name)}</span>
            <span class="chinese">${this._esc(e.chinese)}</span>
          </div>
        </div>
        <div class="meta">
          <span class="badge category">${this._esc(e.category || 'concept')}</span>
          <span class="badge ${isPending ? 'pending' : 'active'}">${e.status || 'active'}</span>
        </div>
        ${
          e.description
            ? html`
                <div class="description ${this._expanded ? 'expanded' : ''}">
                  ${this._esc(e.description)}
                </div>
                ${
                  hasLongDesc
                    ? html`
                        <span
                          class="toggle-link"
                          @click=${() => (this._expanded = !this._expanded)}
                        >
                          ${this._expanded ? 'Less' : 'More'}
                        </span>
                      `
                    : ''
                }
              `
            : ''
        }
        ${
          e.alternatives && e.alternatives.length > 0
            ? html`
                <div class="alts">Also: ${e.alternatives.map((a) => this._esc(a)).join(', ')}</div>
              `
            : ''
        }
        <div class="actions">
          ${
            isPending
              ? html` <button class="btn btn-primary" @click=${this._approve}>Approve</button> `
              : ''
          }
          <button class="btn" @click=${() => (this._editing = !this._editing)}>Edit</button>
          <button class="btn btn-danger" @click=${this._delete}>Delete</button>
        </div>
        <div class="edit-row ${this._editing ? 'open' : ''}">
          <input class="edit-name" .value=${e.name} placeholder="Translation" />
          <textarea
            class="edit-desc"
            .value=${e.description || ''}
            placeholder="Description"
          ></textarea>
          <div class="edit-actions">
            <button class="btn btn-primary" @click=${this._save}>Save</button>
            <button class="btn" @click=${() => (this._editing = false)}>Cancel</button>
          </div>
        </div>
      </div>
    `;
  }

  private _esc(s: string): string {
    if (!s) return '';
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  private _approve() {
    this.dispatchEvent(
      new CustomEvent('approve-term', { detail: this.entry!.id, bubbles: true, composed: true }),
    );
  }

  private _save() {
    const shadow = this.shadowRoot!;
    const nameInput = shadow.querySelector('.edit-name') as HTMLInputElement;
    const descInput = shadow.querySelector('.edit-desc') as HTMLTextAreaElement;
    this.dispatchEvent(
      new CustomEvent('save-term', {
        detail: {
          termId: this.entry!.id,
          name: nameInput?.value.trim(),
          description: descInput?.value.trim(),
        },
        bubbles: true,
        composed: true,
      }),
    );
    this._editing = false;
  }

  private _delete() {
    if (!confirm('Delete this term?')) return;
    this.dispatchEvent(
      new CustomEvent('delete-term', { detail: this.entry!.id, bubbles: true, composed: true }),
    );
  }
}

customElements.define('xt-term-card', XtTermCard);
