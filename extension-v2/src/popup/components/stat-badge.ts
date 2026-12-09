import { LitElement, html, css } from 'lit';

import { tokens } from '../styles/tokens';

export class XtStatBadge extends LitElement {
  static styles = [
    tokens,
    css`
      :host {
        display: flex;
        gap: 8px;
      }
      .stat {
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        padding: 6px 12px;
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        flex: 1;
        text-align: center;
      }
      .stat .value {
        font-weight: 700;
        font-size: var(--text-md);
        color: var(--color-primary);
        display: block;
      }
      .stat.pending .value {
        color: var(--color-warning);
      }
    `,
  ];

  static properties = {
    termCount: { type: Number },
    pendingCount: { type: Number },
  };

  termCount = 0;
  pendingCount = 0;

  render() {
    return html`
      <div class="stat">
        <span class="value">${this.termCount}</span>
        terms
      </div>
      <div class="stat pending">
        <span class="value">${this.pendingCount}</span>
        pending
      </div>
    `;
  }
}

customElements.define('xt-stat-badge', XtStatBadge);
