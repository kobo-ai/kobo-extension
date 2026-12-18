import { native, env } from './bridge.js';
import { el } from '../../extension/lib/ui.js';

export function setupBrowser() {
  const section = document.getElementById('mac-section');
  const status = document.getElementById('mac-status');
  const connect = document.getElementById('mac-toggle');
  const welcome = document.getElementById('welcome');
  const restore = document.getElementById('welcome-restore');
  const start = el('button',{class:'btn primary', type:'button', text:'Connect browser', id:'pair-browser'});
  const intro = el('section',{class:'mac-import'},el('strong',{text:'Already using KOBO in Dia?'}),
    el('p',{text:'Use the same notes and deals on your Mac.'}),start);
  welcome.insertBefore(intro,document.getElementById('start-own'));
  document.getElementById('start-own').classList.remove('primary');
  restore.textContent = 'Open backup';
  section.hidden = false;
  section.querySelector('h3').textContent = 'Browser';
  connect.disabled = false;
  connect.textContent = 'Connect browser';
  const registered = () => {
    status.textContent = 'Browser approved. Look for “Connected to Mac” in KOBO in Dia.';
    connect.textContent = 'Connect browser';
  };
  if (env.registered) registered();
  else status.textContent = 'Use the same Brain in Dia and on this Mac.';

  const title = el('h2',{id:'pair-heading'});
  const info = el('p',{'aria-live':'polite'});
  const code = el('strong',{class:'pair-code'});
  const approve = el('button',{class:'btn primary',type:'button',text:'Allow connection'});
  const close = el('button',{class:'btn',type:'button',text:'Cancel'});
  const dialog = el('dialog',{class:'sheet kobo-pair','aria-labelledby':title.id},title,info,code,el('div',{class:'row'},approve,close));
  document.body.append(dialog);
  let active = false;
  function failed(message) {
    title.textContent = 'Try connecting again';
    info.textContent = message;
    approve.hidden = code.hidden = true;
    close.textContent = 'Done';
  }
  window.koboPairEvent = event => {
    if (!active || !dialog.open) return;
    if (event.state === 'waiting') {
      info.textContent = 'Open KOBO in Dia and choose Connect Mac. Already connected? Choose Settings → Check connection. This window waits for two minutes.';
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
      registered();
      start.textContent = 'Connect another browser';
      intro.querySelector('p').textContent = 'Finish in Dia, or create a new Brain here if both are empty.';
    } catch (e) { failed(e.message); }
  };
}
