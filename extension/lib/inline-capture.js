// Runs in the extension's isolated world. The website can neither read the form
// nor receive the one-time token sent directly to the extension frame.
export function mountCapture(url, token) {
  globalThis.koboInlineClose?.();
  const host = document.createElement('div');
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:0 0 0 auto!important;width:min(420px,100vw)!important;height:100dvh!important;z-index:2147483647!important;display:block!important;';
  const frame = document.createElement('iframe');
  frame.title = 'Save to KOBO';
  frame.style.cssText = 'width:100%;height:100%;border:0;background:white;box-shadow:-4px 0 20px #0002;';
  const origin = new URL(url).origin;
  const root = host.attachShadow({ mode: 'closed' });
  root.append(frame);
  return new Promise(resolve => {
    const close = () => {
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      host.remove();
      delete globalThis.koboInlineClose;
      resolve(false);
    };
    function receive(event) {
      if (event.source !== frame.contentWindow || event.origin !== origin) return;
      if (event.data === 'kobo.ready') frame.contentWindow.postMessage({ type: 'kobo.start', token }, origin);
      if (event.data === 'kobo.open') { clearTimeout(timer); resolve(true); }
      if (event.data === 'kobo.close') close();
    }
    const timer = setTimeout(close, 2500);
    globalThis.koboInlineClose = close;
    window.addEventListener('message', receive);
    frame.src = url;
    document.documentElement.append(host);
  });
}

export function authorizeCaptureFrame() {
  const parentOrigin = location.ancestorOrigins[0];
  return new Promise(resolve => {
    async function start(event) {
      if (event.source !== parent || event.origin !== parentOrigin || event.data?.type !== 'kobo.start') return;
      const tabId = await chrome.runtime.sendMessage({ type: 'kobo.verifyInline', token: event.data.token });
      if (!Number.isInteger(tabId)) return;
      window.removeEventListener('message', start);
      resolve(tabId);
    }
    window.addEventListener('message', start);
    parent.postMessage('kobo.ready', parentOrigin);
  });
}
