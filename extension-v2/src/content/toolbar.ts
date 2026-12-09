// ─── Shadow DOM Toolbar ───────────────────────────────────────

let toolbarHost: HTMLDivElement | null = null;
let toolbarRoot: ShadowRoot | null = null;

export type ToolbarState = 'hidden' | 'translating' | 'translated' | 'showing-original' | 'error';

interface ToolbarCallbacks {
  onToggle: () => void;
  onUndo: () => void;
  onRetry: () => void;
  onAutoChange: (checked: boolean) => void;
}

const STYLES = `
  :host {
    all: initial;
    display: block;
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 2147483647;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  }

  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 7px 16px;
    background: #ffffff;
    border-bottom: 1px solid #e2e8f0;
    box-shadow: 0 1px 3px rgba(0,0,0,0.06);
    font-size: 12px;
    color: #334155;
    gap: 12px;
  }

  .left {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .status-text {
    font-weight: 500;
    font-size: 11px;
    color: #64748b;
    white-space: nowrap;
  }
  .status-text.translating { color: #2563eb; }
  .status-text.error { color: #dc2626; }
  .status-text.translated { color: #16a34a; }

  .progress-bar {
    width: 120px;
    height: 4px;
    background: #e2e8f0;
    border-radius: 2px;
    overflow: hidden;
  }
  .progress-fill {
    height: 100%;
    background: #2563eb;
    border-radius: 2px;
    transition: width 0.3s ease;
  }

  .right {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  button {
    font-family: inherit;
    font-size: 11px;
    padding: 4px 10px;
    border: 1px solid #d1d5db;
    border-radius: 5px;
    background: #fff;
    color: #374151;
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.15s ease;
  }
  button:hover {
    background: #f1f5f9;
    border-color: #cbd5e1;
  }
  button:active {
    background: #e2e8f0;
  }

  .btn-primary {
    background: #2563eb;
    color: #fff;
    border-color: #2563eb;
  }
  .btn-primary:hover {
    background: #1d4ed8;
  }

  .btn-danger {
    color: #dc2626;
    border-color: #fecaca;
  }
  .btn-danger:hover {
    background: #fef2f2;
  }

  .btn-retry {
    background: #2563eb;
    color: #fff;
    border-color: #2563eb;
  }

  .auto-label {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    color: #64748b;
    cursor: pointer;
    user-select: none;
  }
  .auto-label input {
    margin: 0;
    width: 14px;
    height: 14px;
  }
`;

export function createToolbar(): void {
  if (toolbarHost) return;

  toolbarHost = document.createElement('div');
  toolbarHost.id = 'xt-toolbar-host';
  toolbarRoot = toolbarHost.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = STYLES;
  toolbarRoot.appendChild(style);

  const banner = document.createElement('div');
  banner.className = 'banner';
  banner.innerHTML = `
    <div class="left">
      <span class="status-text">Translated</span>
      <div class="progress-bar" style="display:none;">
        <div class="progress-fill" style="width:0%"></div>
      </div>
    </div>
    <div class="right">
      <button class="toggle-btn">Show Original</button>
      <button class="undo-btn btn-danger">Undo</button>
      <label class="auto-label">
        <input type="checkbox" class="auto-cb">
        <span>Auto</span>
      </label>
    </div>
  `;
  toolbarRoot.appendChild(banner);

  document.body.insertBefore(toolbarHost, document.body.firstChild);
}

function getEl(selector: string): HTMLElement | null {
  return toolbarRoot?.querySelector(selector) as HTMLElement | null;
}

export function showToolbar(callbacks: ToolbarCallbacks, autoTranslate: boolean): void {
  if (!toolbarHost) createToolbar();

  toolbarHost!.style.display = 'block';

  const toggleBtn = getEl('.toggle-btn');
  const undoBtn = getEl('.undo-btn');
  const autoCb = getEl('.auto-cb') as HTMLInputElement | null;

  toggleBtn?.addEventListener('click', callbacks.onToggle);
  undoBtn?.addEventListener('click', callbacks.onUndo);
  autoCb?.addEventListener('change', (e) => {
    callbacks.onAutoChange((e.target as HTMLInputElement).checked);
  });

  if (autoCb) autoCb.checked = autoTranslate;
}

export function hideToolbar(): void {
  if (toolbarHost) {
    toolbarHost.style.display = 'none';
  }
}

export function removeToolbar(): void {
  if (toolbarHost) {
    toolbarHost.remove();
    toolbarHost = null;
    toolbarRoot = null;
  }
}

export function updateProgress(done: number, total: number): void {
  const statusText = getEl('.status-text');
  const progressBar = getEl('.progress-bar');
  const progressFill = getEl('.progress-fill');
  const toggleBtn = getEl('.toggle-btn');
  const undoBtn = getEl('.undo-btn');

  if (statusText) {
    statusText.textContent = `Translating ${done}/${total}`;
    statusText.className = 'status-text translating';
  }
  if (progressBar) progressBar.style.display = 'block';
  if (progressFill) progressFill.style.width = `${Math.round((done / total) * 100)}%`;
  if (toggleBtn) toggleBtn.style.display = 'none';
  if (undoBtn) undoBtn.style.display = 'none';
}

export function setTranslated(): void {
  const statusText = getEl('.status-text');
  const progressBar = getEl('.progress-bar');
  const toggleBtn = getEl('.toggle-btn');
  const undoBtn = getEl('.undo-btn');

  if (statusText) {
    statusText.textContent = 'Translated';
    statusText.className = 'status-text translated';
  }
  if (progressBar) progressBar.style.display = 'none';
  if (toggleBtn) {
    toggleBtn.style.display = '';
    toggleBtn.textContent = 'Show Original';
    toggleBtn.className = 'toggle-btn';
  }
  if (undoBtn) {
    undoBtn.style.display = '';
    undoBtn.textContent = 'Undo';
    undoBtn.className = 'undo-btn btn-danger';
  }
}

export function setShowingOriginal(): void {
  const statusText = getEl('.status-text');
  const toggleBtn = getEl('.toggle-btn');

  if (statusText) {
    statusText.textContent = 'Showing Original';
    statusText.className = 'status-text';
  }
  if (toggleBtn) {
    toggleBtn.textContent = 'Show Translation';
  }
}

export function setError(message: string, _onRetry: () => void): void {
  const statusText = getEl('.status-text');
  const progressBar = getEl('.progress-bar');
  const toggleBtn = getEl('.toggle-btn');
  const undoBtn = getEl('.undo-btn');

  if (statusText) {
    statusText.textContent = message;
    statusText.className = 'status-text error';
  }
  if (progressBar) progressBar.style.display = 'none';
  if (toggleBtn) toggleBtn.style.display = 'none';
  if (undoBtn) {
    undoBtn.style.display = '';
    undoBtn.textContent = 'Retry';
    undoBtn.className = 'undo-btn btn-retry';
  }
}

export function updateAutoCheckbox(checked: boolean): void {
  const autoCb = getEl('.auto-cb') as HTMLInputElement | null;
  if (autoCb) autoCb.checked = checked;
}

export function isToolbarMounted(): boolean {
  return toolbarHost !== null && toolbarHost.style.display !== 'none';
}
