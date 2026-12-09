import { LitElement, html, css } from 'lit';

import { tokens, baseStyles } from './styles/tokens';
import './components/navbar';
import './components/toast';
import './views/main-view';
import './views/glossary-view';
import './views/settings-view';

type Panel = 'main' | 'glossary' | 'settings';

export class XtApp extends LitElement {
  static styles = [
    tokens,
    baseStyles,
    css`
      :host {
        display: block;
      }
    `,
  ];

  static properties = {
    _panel: { state: true },
    _novelId: { state: true },
  };

  _panel: Panel = 'main';
  _novelId: string | null = null;

  private _navigateTo = (view: Panel) => {
    if (view === 'glossary' || view === 'main' || view === 'settings') {
      this._panel = view;
      this.requestUpdate();
      if (view === 'main') this._loadState();
    }
  };

  connectedCallback() {
    super.connectedCallback();
    this._loadState();
  }

  async _loadState() {
    try {
      const state = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
      this._novelId = state.currentNovel || null;
    } catch {
      /* ignore */
    }
  }

  private _onToast(e: CustomEvent) {
    const toast = this.shadowRoot?.querySelector('xt-toast') as unknown as {
      show: (m: string, t: string, d?: number) => void;
    };
    if (toast) {
      const { message, type } = e.detail as { message: string; type: string };
      toast.show(message, type as 'success' | 'error' | 'info');
    }
  }

  render() {
    const titles: Record<Panel, string> = {
      main: 'Xianxia Translator',
      glossary: 'Glossary',
      settings: 'Settings',
    };
    const showBack = this._panel !== 'main';

    return html`
      <xt-navbar
        panel=${this._panel}
        .title=${titles[this._panel]}
        .showBack=${showBack}
        .navigateTo=${this._navigateTo}
      ></xt-navbar>

      <xt-main-view
        class="view ${this._panel === 'main' ? 'active' : ''}"
        .navigateTo=${this._navigateTo}
        @toast=${this._onToast}
      ></xt-main-view>

      <xt-glossary-view
        class="view ${this._panel === 'glossary' ? 'active' : ''}"
        .novelId=${this._novelId}
        @toast=${this._onToast}
      ></xt-glossary-view>

      <xt-settings-view
        class="view ${this._panel === 'settings' ? 'active' : ''}"
        @toast=${this._onToast}
      ></xt-settings-view>

      <xt-toast @toast=${this._onToast}></xt-toast>
    `;
  }
}

customElements.define('xt-app', XtApp);
