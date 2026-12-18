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

const keys = ['kobo.brain','kobo.dealReviews'];
const count = (n,unit) => n + ' ' + unit + (n === 1 ? '' : 's');
const stats = (brain,deals = []) => {
  const pages = Object.keys(brain?.files || {}).length;
  const sources = deals.reduce((n,deal)=>n+(deal.notes?.length || 0),0);
  return pages || deals.length ? [count(pages,'page'), count(deals.length,'deal'), count(sources,'source')].join(' · ') : 'Empty';
};

// The browser supplies the extension origin. Never send workspace data to HTTP.
async function register(code, signal) {
  let response;
  try {
    response = await fetch('http://127.0.0.1:49723/kobo/pair/'+code, {
      method:'POST', credentials:'omit', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer', signal,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    return false; // A previously registered app can connect without the listener.
  }
  if (!response.ok || await response.text() !== 'ok') throw Error('Connection cancelled. Start again on your Mac.');
  return true;
}

export function setupMacCapture() {
  if (globalThis.koboMac || !navigator.userAgent.includes('Macintosh')) return;
  const $ = id => document.getElementById(id);
  const make = (tag,text,className) => {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const button = $('mac-toggle');
  const status = $('mac-status');
  const check = make('button','Check connection','quiet');
  const welcome = make('button','Connect Mac','btn');
  const quick = make('button','Connect Mac','quiet');
  const dialog = make('dialog','','sheet kobo-pair');
  const title = make('h2','');
  title.id = 'mac-setup-title';
  dialog.setAttribute('aria-labelledby',title.id);
  const intro = make('p','');
  intro.setAttribute('role','status');
  const code = make('strong','','pair-code');
  const summary = make('div','','pair-summary');
  const cancel = make('button','Cancel','btn');
  const next = make('button','','btn primary');
  const actions = make('div','','row');
  actions.append(next,cancel);
  dialog.append(title,intro,code,summary,actions);
  document.body.append(dialog);
  $('mac-section').append(check);
  $('welcome').insertBefore(welcome,$('see-demo'));
  $('mac-label').after(quick);
  let connected, controller, committing = false;
  async function render() {
    connected = await macEnabled();
    $('mac-section').hidden = false;
    $('mac-label').hidden = check.hidden = !connected;
    quick.hidden = connected;
    welcome.textContent = connected ? 'Open Mac app' : 'Connect Mac';
    button.textContent = connected ? 'Disconnect Mac' : 'Connect Mac';
    status.textContent = connected ? 'You’re using the Mac Brain. Disconnect to return to your browser copy.'
      : 'Open KOBO Brain on your Mac and choose Connect browser.';
    button.disabled = false;
  }
  function show(heading,message,action,run) {
    title.textContent = heading;
    intro.textContent = message;
    code.hidden = summary.hidden = true;
    next.hidden = !action;
    next.textContent = action || '';
    next.onclick = run || null;
    cancel.textContent = 'Cancel';
    if (!dialog.open) dialog.showModal();
  }
  cancel.onclick = () => dialog.close();
  dialog.oncancel = e => { if (committing) e.preventDefault(); };
  dialog.onclose = () => controller?.abort();
  const fail = err => {
    if (!dialog.open) return;
    show('Connect Mac',err.message === 'workspace_changed' ? 'Your Brain changed. Review the latest data and try again.' : err.message,'Try again',begin);
  };
  async function finish(local,mac,copy) {
    if (committing) return;
    committing = cancel.disabled = true;
    show(copy ? 'Copying to Mac…' : 'Connecting…','Keep this tab open.');
    try {
      await navigator.locks.request(keys[0],()=>navigator.locks.request(keys[1],async()=>{
        const latest = await chrome.storage.local.get(keys);
        if (JSON.stringify(local) !== JSON.stringify(latest)) throw Error('workspace_changed');
        if (copy) {
          const result = await macRequest({op:'migrate',expected:mac.revision,json:JSON.stringify(local)});
          if (!result.revision) throw Error('Check the Mac app and try again.');
        } else if (mac.revision && (await macRequest({op:'catalog'})).revision !== mac.revision) {
          throw Error('workspace_changed');
        }
        // Close before the workspace switch so this setup sheet isn't treated as an editor.
        dialog.close();
        await chrome.storage.local.set({[MAC_KEY]:true});
      }));
    } catch (e) { if (!dialog.open) dialog.showModal(); fail(e); }
    finally { committing = cancel.disabled = false; }
  }
  async function begin() {
    controller?.abort();
    controller = new AbortController();
    const {signal} = controller;
    show('Connect Mac','Allow KOBO to communicate with your Mac.');
    try {
      if (!await chrome.permissions.request({permissions:['nativeMessaging']})) throw Error('Allow communication with the Mac app to continue.');
      if (signal.aborted) return;
      const digits = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6,'0');
      show('Check the code on your Mac','Approve the connection in KOBO Brain if the codes match.');
      code.textContent = digits;
      code.hidden = false;
      const timeout = setTimeout(() => {
        if (signal.aborted) return;
        controller.abort();
        fail(Error('The connection timed out. Start again on your Mac.'));
      },125000);
      const paired = await register(digits,signal).finally(()=>clearTimeout(timeout));
      if (signal.aborted) return;
      let mac;
      try { mac = await macRequest({op:'catalog'}); }
      catch {
        throw Error(paired ? 'Open the installed Mac app and try again.' : 'In KOBO Brain on your Mac, choose Connect browser, then try again here.');
      }
      if (!mac.sharedWorkspace) throw Error('Update the KOBO Mac app and try again.');
      if (signal.aborted) return;
      if (connected) {
        show('Connected to Mac','Both windows use the same Brain.','Done',()=>dialog.close());
        cancel.hidden = true;
        return;
      }
      const local = await chrome.storage.local.get(keys);
      if (signal.aborted) return;
      const browser = stats(local[keys[0]],local[keys[1]]);
      const desktop = stats(mac.brain,mac.deals);
      if (browser === 'Empty') return finish(local,mac,false);
      if (desktop === 'Empty' && !mac.canImport) throw Error('The Mac Brain is unavailable for import. Check the Mac version and Claude sharing settings.');
      const copy = desktop === 'Empty';
      show(copy ? 'Bring your Brain to Mac?' : 'Use the Brain on your Mac?',
        copy ? 'Copy your notes, deals and sources once. Future edits appear in both windows.' :
          'Your browser copy stays separate. Disconnect to return to it. Nothing will be merged or replaced.',
        copy ? 'Copy and connect' : 'Use Mac Brain',()=>finish(local,mac,copy));
      summary.replaceChildren();
      for (const [label,value] of [['Browser',browser],['Mac',desktop]]) {
        const row = make('div','');
        row.append(make('strong',label),make('span',value));
        summary.append(row);
      }
      summary.hidden = false;
      cancel.focus();
    } catch (e) { if (!signal.aborted) fail(e); }
  }
  check.onclick = quick.onclick = () => { cancel.hidden = false; begin(); };
  welcome.onclick = () => connected ? macRequest({op:'open'}).catch(e=>{status.textContent=e.message;}) : quick.click();
  button.onclick = async () => {
    if (!connected) return quick.click();
    try { await disconnectMac(); }
    catch (e) { status.textContent = e.message; }
  };
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area === 'local' && changes[MAC_KEY]) render();
  });
  render();
}
