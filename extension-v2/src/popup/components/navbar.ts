import { LitElement, html } from 'lit';

import { tokens } from '../styles/tokens';

type Panel = 'main' | 'glossary' | 'settings';

export class XtNavbar extends LitElement {
  static styles = tokens;

  static properties = {
    panel: { type: String },
    title: { type: String },
    showBack: { type: Boolean },
    navigateTo: { type: Function },
  };

  panel: Panel = 'main';
  title = 'Xianxia Translator';
  showBack = false;
  navigateTo: (view: Panel) => void = () => {};

  render() {
    return html`
      <div class="header">
        ${
          this.showBack
            ? html`<button class="back-btn" @click=${this._goBack}>&larr; Back</button>`
            : html`<span></span>`
        }
        <h1>${this.title}</h1>
        ${
          this.panel === 'main'
            ? html`<button class="btn-icon" @click=${this._goSettings} title="Settings">
                &#9881;
              </button>`
            : html`<span></span>`
        }
      </div>
      <style>
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 14px;
          background: var(--color-surface);
          border-bottom: 1px solid var(--color-border);
          position: sticky;
          top: 0;
          z-index: 10;
        }
        .header h1 {
          font-size: 14px;
          font-weight: 700;
          color: var(--color-text);
        }
        .back-btn {
          background: none;
          border: none;
          color: var(--color-text-secondary);
          cursor: pointer;
          font-size: 13px;
          padding: 4px 2px;
          font-family: inherit;
        }
        .back-btn:hover {
          color: var(--color-text);
        }
        .btn-icon {
          width: 28px;
          height: 28px;
          border: none;
          background: var(--color-bg);
          border-radius: var(--radius-md);
          cursor: pointer;
          font-size: 15px;
          line-height: 1;
          color: var(--color-text-secondary);
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .btn-icon:hover {
          background: var(--color-border);
        }
      </style>
    `;
  }

  private _goBack() {
    this.navigateTo('main');
  }

  private _goSettings() {
    this.navigateTo('settings');
  }
}

customElements.define('xt-navbar', XtNavbar);
