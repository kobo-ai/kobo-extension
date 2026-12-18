import { native, env, ready, refresh } from './bridge.js';
import { newNote, importFile, importDocuments, exportWorkspace, showOnGraph, setView } from '../../extension/brain-page.js';
import { el, sheet } from '../../extension/lib/ui.js';
import { runChecks } from './checks.js';

const $ = id => document.getElementById(id);
const restore = $('welcome-restore');
restore.className = 'btn';
restore.textContent = 'Open a KOBO backup…';
$('welcome').append(el('section',{class:'mac-import'},
  el('strong',{text:'Already using KOBO?'}),
  el('p',{text:'In the extension, choose Settings → Export backup. Open the ZIP here to copy your Brain, deals and sources to this Mac.'}),restore));
$('edition').textContent = 'Mac beta · ' + env.version;
$('preferences').querySelector('section').append(
  el('button',{class:'quiet mac-backups',text:'Show automatic backups in Finder',onclick:() => native('backups')}),
  el('p',{class:'muted',text:'KOBO keeps the last 10 saved versions on this Mac, including copies of deleted notes. Share drafts stay separate.'}));
$('capture-shortcut').addEventListener('click',event => {
  event.stopImmediatePropagation();
  sheet($('sheet'),{modal:true,title:'Quick capture',
    intro:(env.shortcut ? 'Press ⌃⌥N from any app, then paste or type a note.' : 'Choose Quick Capture in the KOBO menu bar. ⌃⌥N is unavailable.') +
      ' In apps that support Services, select text and choose Services → Save Selection to KOBO.',
    actions:[{label:'Done',primary:true,run:close=>close()}]});
},true);
$('preferences').querySelector('a').onclick = event => {
  event.preventDefault();
  native('alert',{text:'Your Brain, deals and automatic backups stay on this Mac. Connecting Claude creates a separate reading copy of the pages and deals you select. ZIP backups and .kobo files contain readable text. Review files before sharing.'});
};
if (!env.test) await refresh();
async function action({kind,name,data,text,path}) {
  if (document.querySelector('dialog[open], #sheet:not([hidden]), #kickoff:not([hidden]), #wiki:not([hidden]) textarea, #topic-bar:not([hidden])')) {
    throw Error('Finish the open edit or close the dialog first.');
  }
  switch(kind) {
    case 'capture': {
      if (text?.length > 4000) throw Error('Select up to 4,000 characters, or import a text file.');
      newNote();
      $('n-text').value = text || '';
      if (!text) $('n-text').focus();
      break;
    }
    case 'open': {
      const file = new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name);
      if (/\.zip$/i.test(name)) {
        try { await importFile(file); }
        catch { await native('alert',{text:'Could not restore that ZIP. Check that it is a KOBO backup and try again.'}); }
      }
      else importDocuments([file]);
      break;
    }
    case 'export': await exportWorkspace(); break;
    case 'claude': $('claude').click(); break;
    case 'settings': $('settings').click(); break;
    case 'search': $('search').focus(); break;
    case 'brain': if (path) showOnGraph(path); else setView('brain'); break;
    case 'deals': case 'wiki': setView(kind); break;
  }
  return 'done';
}
ready(action);
if (env.test) await runChecks(action);
