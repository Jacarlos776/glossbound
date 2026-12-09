import { css } from 'lit';

export const tokens = css`
  :host {
    --color-bg: #f8fafc;
    --color-surface: #ffffff;
    --color-border: #e2e8f0;
    --color-border-hover: #cbd5e1;
    --color-primary: #2563eb;
    --color-primary-hover: #1d4ed8;
    --color-primary-light: #eff6ff;
    --color-primary-text: #1e40af;
    --color-success: #16a34a;
    --color-success-light: #f0fdf4;
    --color-success-text: #166534;
    --color-warning: #d97706;
    --color-warning-light: #fffbeb;
    --color-warning-text: #92400e;
    --color-danger: #dc2626;
    --color-danger-light: #fef2f2;
    --color-danger-text: #991b1b;
    --color-text: #0f172a;
    --color-text-secondary: #64748b;
    --color-text-muted: #94a3b8;

    --space-xs: 4px;
    --space-sm: 8px;
    --space-md: 12px;
    --space-lg: 16px;
    --space-xl: 24px;

    --font-sans: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    --text-xs: 10px;
    --text-sm: 11px;
    --text-base: 12px;
    --text-md: 13px;
    --text-lg: 15px;
    --text-xl: 18px;

    --radius-sm: 4px;
    --radius-md: 6px;
    --radius-lg: 8px;
    --radius-xl: 12px;

    --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.05);
    --shadow-md: 0 4px 6px -1px rgba(0, 0, 0, 0.07), 0 2px 4px -2px rgba(0, 0, 0, 0.05);
    --shadow-lg: 0 10px 15px -3px rgba(0, 0, 0, 0.08), 0 4px 6px -4px rgba(0, 0, 0, 0.04);

    --transition-fast: 150ms ease;
    --transition-base: 200ms ease;
  }
`;

export const baseStyles = css`
  *,
  *::before,
  *::after {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  :host {
    display: block;
    width: 360px;
    min-height: 400px;
    font-family: var(--font-sans);
    font-size: var(--text-base);
    color: var(--color-text);
    background: var(--color-bg);
  }

  .view {
    display: none;
    animation: fadeIn 0.2s ease;
  }
  .view.active {
    display: block;
  }

  @keyframes fadeIn {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .divider {
    height: 1px;
    background: var(--color-border);
    margin: 4px 14px;
  }

  .label {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--color-text-secondary);
    margin-bottom: 4px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 6px 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    cursor: pointer;
    font-size: var(--text-sm);
    font-family: inherit;
    transition: all var(--transition-fast);
    white-space: nowrap;
  }
  .btn:hover {
    background: #f1f5f9;
  }
  .btn:active {
    background: var(--color-border);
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

  .btn-danger {
    color: var(--color-danger);
    border-color: var(--color-danger);
  }
  .btn-danger:hover {
    background: var(--color-danger-light);
  }

  .btn-ghost {
    background: none;
    border-color: transparent;
    color: var(--color-text-secondary);
  }
  .btn-ghost:hover {
    background: #f1f5f9;
    color: var(--color-text);
  }

  .btn-sm {
    padding: 3px 8px;
    font-size: var(--text-xs);
  }
  .btn-full {
    width: 100%;
  }

  .input {
    width: 100%;
    padding: 6px 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);
    font-family: inherit;
    color: var(--color-text);
    background: var(--color-surface);
    transition: border-color var(--transition-fast);
  }
  .input:focus {
    outline: none;
    border-color: var(--color-primary);
    box-shadow: 0 0 0 2px var(--color-primary-light);
  }
  .input::placeholder {
    color: var(--color-text-muted);
  }

  select.input {
    cursor: pointer;
    appearance: none;
    background-image: url("data:image/svg+xml,%3Csvg width='8' height='5' viewBox='0 0 8 5' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M1 1l3 3 3-3' stroke='%2364748b' stroke-width='1.5' fill='none'/%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 10px center;
    padding-right: 28px;
  }

  textarea.input {
    resize: vertical;
    min-height: 60px;
  }
`;
