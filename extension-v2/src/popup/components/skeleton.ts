import { css, html, LitElement } from 'lit';

import { tokens } from '../styles/tokens';

customElements.define(
  'xt-skeleton',
  class extends LitElement {
    static styles = [
      tokens,
      css`
        .skeleton {
          background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
          background-size: 200% 100%;
          animation: shimmer 1.5s infinite;
          border-radius: var(--radius-md);
        }
        .skeleton-line {
          height: 12px;
          margin-bottom: 8px;
        }
        .skeleton-line:last-child {
          width: 60%;
        }
        @keyframes shimmer {
          0% {
            background-position: 200% 0;
          }
          100% {
            background-position: -200% 0;
          }
        }
      `,
    ];

    render() {
      return html`
        <div class="skeleton skeleton-line"></div>
        <div class="skeleton skeleton-line"></div>
        <div class="skeleton skeleton-line" style="width:80%"></div>
        <div class="skeleton skeleton-line"></div>
      `;
    }
  },
);
