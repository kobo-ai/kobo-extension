const host = 'com.kobonow.brain';
export const macPort = () => chrome.runtime.connectNative(host);
export async function disconnectMac() {
  await chrome.storage.local.remove(MAC_KEY);
  await chrome.permissions.remove({permissions:['nativeMessaging']});
}
export const MAC_KEY = 'kobo.macCapture';
export async function macEnabled() {
  return (await chrome.storage.local.get(MAC_KEY))[MAC_KEY] === true;
}

export async function macRequest(request) {
  let reply;
  try {
    reply = await chrome.runtime.sendNativeMessage(host, request);
  } catch (error) {
    throw Error('Can’t reach KOBO Brain. ' + error.message);
  }
  if (!reply || reply.error) throw Error(reply?.error || 'No response from KOBO Brain on your Mac.');
  return reply;
}

export function setupMacCapture() {
  if (globalThis.koboMac || !navigator.userAgent.includes('Macintosh')) return;
  const section = document.getElementById('mac-section');
  const button = document.getElementById('mac-toggle');
  const status = document.getElementById('mac-status');
  const label = document.getElementById('mac-label');
  const access = {permissions:['nativeMessaging']};
  let connected;
  async function render() {
    connected = await macEnabled();
    section.hidden = false;
    label.hidden = !connected;
    button.textContent = connected ? 'Disconnect Mac' : 'Connect Mac';
    status.textContent = connected ? 'You’re using the same Brain and deals as the Mac app. Disconnect to return to your browser copy.'
      : 'View and edit the Mac Brain here. Your browser copy stays separate.';
    button.disabled = false;
  }
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (connected) {
        await disconnectMac();
      } else {
        if (!await chrome.permissions.request(access)) throw Error('Allow access to the Mac app to connect.');
        status.textContent = 'Connecting…';
        const reply = await macRequest({op:'catalog'});
        if (!reply.sharedWorkspace) throw Error('Update the KOBO Mac app and retry.');
        await chrome.storage.local.set({[MAC_KEY]:true});
      }
      await render();
    } catch (e) {
      status.textContent = e.message;
      button.disabled = false;
    }
  };
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area === 'local' && changes[MAC_KEY]) render();
  });
  render();
}
