import { defineConfig } from 'wxt';

/**
 * jieba-wasm's web build defaults to `new URL('jieba_rs_wasm_bg.wasm',
 * import.meta.url)`, which Vite inlines into background.js as ~5 MB of
 * base64. The worker always passes its own URL (public/jieba.wasm), so drop
 * the unused default.
 */
const dropJiebaDefaultWasm = {
  name: 'drop-jieba-default-wasm',
  transform(code: string, id: string) {
    if (!id.replace(/\\/g, '/').includes('jieba-wasm/pkg/web/jieba_rs_wasm.js')) return null;
    const target = "new URL('jieba_rs_wasm_bg.wasm', import.meta.url)";
    if (!code.includes(target))
      throw new Error('jieba-wasm changed: update drop-jieba-default-wasm');
    return code.replace(target, 'undefined');
  },
};

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [dropJiebaDefaultWasm] }),
  manifest: {
    name: 'Glossbound',
    description:
      'Chinese-to-English webnovel translation that keeps names and terms consistent across chapters.',
    // activeTab + scripting: translate chapters on sites without a built-in rule (D76).
    permissions: ['storage', 'activeTab', 'scripting'],
    host_permissions: ['https://generativelanguage.googleapis.com/*'],
    // Other providers' servers, asked for one at a time when the reader saves them in Settings.
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    // jieba-wasm (TF-IDF segmentation) runs in the service worker.
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
    },
  },
});
