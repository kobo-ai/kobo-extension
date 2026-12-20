import { native, env } from './bridge.js';
import { el } from '../../extension/lib/ui.js';

export function setupBrowser() {
  const section = document.getElementById('mac-section');
  const status = document.getElementById('mac-status');
  const connect = document.getElementById('mac-toggle');
  const welcome = document.getElementById('welcome');
  const create = document.getElementById('start-own');
  const start = el('button',{class:'btn', type:'button', id:'pair-browser'});
  const hint = el('p',{id:'browser-hint', role:'status'});
  const launch = el('div',{class:'row browser-launch'});
  section.hidden = false;
  section.querySelector('h3').textContent = 'Browser';
  connect.disabled = false;
  connect.textContent = 'Connect browser';
  let approved = env.registered;
  let browsers = [];
  function render() {
    const found = browsers.length > 0;
    const names = new Intl.ListFormat('en').format(browsers);
    const message = found ? 'Found KOBO data in ' + names + '.' : '';
    hint.textContent = message;
    hint.hidden = !found;
    start.textContent = found ? 'Connect browser' : 'Already using KOBO in your browser?';
    start.classList.toggle('primary', found);
    create.classList.toggle('primary', !found);
    if (found) welcome.prepend(hint,start);
    else welcome.append(hint,start);
    status.textContent = [message, approved ? 'Browser approved. Look for “Connected to Mac” in KOBO.' :
      'Use the same Brain in your browser and on this Mac.'].filter(Boolean).join(' ');
  }
  async function discover() {
    try { browsers = await native('detectBrowsers'); }
    catch { browsers = []; }
    render();
  }
  render();
  if (!welcome.hidden) discover();
  document.getElementById('settings').addEventListener('click',discover);
  new MutationObserver(() => { if (!welcome.hidden) discover(); }).observe(welcome,{attributes:true,attributeFilter:['hidden']});

  const title = el('h2',{id:'pair-heading'});
  const info = el('p',{'aria-live':'polite'});
  const code = el('strong',{class:'pair-code'});
  const approve = el('button',{class:'btn primary',type:'button',text:'Allow connection'});
  const close = el('button',{class:'btn',type:'button',text:'Cancel'});
  const dialog = el('dialog',{class:'sheet kobo-pair','aria-labelledby':title.id},title,info,launch,code,el('div',{class:'row'},approve,close));
  document.body.append(dialog);
  let active = false;
  function failed(message) {
    launch.hidden = true;
    title.textContent = 'Try connecting again';
    info.textContent = message;
    approve.hidden = code.hidden = true;
    close.textContent = 'Done';
  }
  window.koboPairEvent = event => {
    if (!active || !dialog.open) return;
    launch.hidden = true;
    if (event.state === 'waiting') {
      launch.replaceChildren(...browsers.map(browser => {
        const button = el('button',{type:'button',class:'btn',text:'Open ' + browser});
        button.onclick = async () => {
          button.disabled = true;
          const opened = await native('openBrowser',{browser}).catch(() => false);
          button.disabled = false;
          if (!opened && !launch.hidden && button.isConnected) info.textContent = 'Open ' + browser + ' manually, then choose Connect Mac in KOBO.';
        };
        return button;
      }));
      launch.hidden = !browsers.length;
      info.textContent = 'Open KOBO in your browser and choose Connect Mac. Already connected? Choose Settings → Check connection. This window waits for two minutes.';
    } else if (event.state === 'confirm') {
      title.textContent = 'Do the codes match?';
      info.textContent = 'Only approve if this code appears in your KOBO extension. It will be able to read and edit this Brain and its deals.' +
        (event.replace === 'yes' ? ' This replaces the previously approved extension.' : '');
      code.textContent = event.code;
      approve.textContent = event.replace === 'yes' ? 'Replace connection' : 'Allow connection';
      approve.hidden = code.hidden = false;
      approve.disabled = false;
      close.focus();
    } else if (event.state === 'expired') failed('The request expired or was cancelled. Start again from Connect browser.');
    else failed('Close any other KOBO setup window and try again.');
  };
  connect.onclick = start.onclick = async () => {
    if (active) return;
    active = true;
    title.textContent = 'Connect browser';
    launch.hidden = true;
    info.textContent = 'Getting ready…';
    approve.hidden = code.hidden = true;
    close.textContent = 'Cancel';
    dialog.showModal();
    try { await native('pairStart'); } catch (e) { failed(e.message); }
  };
  close.onclick = () => dialog.close();
  dialog.onclose = () => {
    if (active) native('pairCancel').catch(()=>{});
    active = false;
  };
  approve.onclick = async () => {
    approve.disabled = true;
    try {
      await native('pairApprove',{code:code.textContent});
      active = false;
      dialog.close();
      approved = true;
      render();
    } catch (e) { failed(e.message); }
  };
}
