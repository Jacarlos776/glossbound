import { LitElement, html, css } from 'lit';

import { tokens } from '../styles/tokens';

type ToastType = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

let toastId = 0;

export class XtToast extends LitElement {
  static styles = [
    tokens,
    css`
      .toast-container {
        position: fixed;
        bottom: 12px;
        left: 14px;
        right: 14px;
        z-index: 100;
        display: flex;
        flex-direction: column;
        gap: 6px;
        pointer-events: none;
      }
      .toast {
        padding: 8px 12px;
        border-radius: var(--radius-md);
        font-size: var(--text-sm);
        font-weight: 500;
        box-shadow: var(--shadow-md);
        animation: slideUp 0.25s ease;
        pointer-events: auto;
      }
      .toast.success {
        background: var(--color-success-light);
        color: var(--color-success-text);
        border: 1px solid #bbf7d0;
      }
      .toast.error {
        background: var(--color-danger-light);
        color: var(--color-danger-text);
        border: 1px solid #fecaca;
      }
      .toast.info {
        background: var(--color-primary-light);
        color: var(--color-primary-text);
        border: 1px solid #bfdbfe;
      }
      @keyframes slideUp {
        from {
          opacity: 0;
          transform: translateY(8px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
    `,
  ];

  static properties = {
    _toasts: { state: true },
  };

  _toasts: ToastItem[] = [];

  show(message: string, type: ToastType = 'info', duration = 3000) {
    const id = ++toastId;
    this._toasts = [...this._toasts, { id, message, type }];
    this.requestUpdate();
    setTimeout(() => {
      this._toasts = this._toasts.filter((t) => t.id !== id);
    }, duration);
  }

  render() {
    if (this._toasts.length === 0) return html``;
    return html`
      <div class="toast-container">
        ${this._toasts.map((t) => html`<div class="toast ${t.type}">${t.message}</div>`)}
      </div>
    `;
  }
}

customElements.define('xt-toast', XtToast);
