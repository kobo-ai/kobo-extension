import { el, download, sheet } from './ui.js';
import { loadDeals } from './deals.js';
import { STATUS_KEY } from './deal-folder.js';
import { workspaceInstaller, claudeInstaller } from './claude.js';
import { shareWorkspace, stopWorkspace } from './workspace.js';

export function setupClaude(trigger, overlay, getBrain) {
  function label(state) { trigger.textContent = state?.kind === 'workspace' ? 'Manage Claude' : 'Connect Claude'; }
  chrome.storage.local.get(STATUS_KEY).then(result => label(result[STATUS_KEY]));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STATUS_KEY]) label(changes[STATUS_KEY].newValue);
  });
  async function open(message = '') {
    const [stored, deals] = await Promise.all([chrome.storage.local.get(STATUS_KEY), loadDeals()]);
    const state = stored[STATUS_KEY];
    const connected = state?.kind === 'workspace';
    const brain = el('input', { type: 'checkbox' });
    brain.checked = state?.scope?.brain ?? true;
    const select = el('select', {}, el('option', { value: 'all', text: 'All deals, including new ones' }),
      el('option', { value: '', text: 'None' }), ...deals.map(d => el('option', { value: d.id, text: d.name })));
    select.value = connected ? (state.scope?.deals ?? '') : 'all';
    if (select.selectedIndex < 0) select.value = '';
    const status = el('p', { role: 'status', class: 'muted', text: message || state?.error ||
      (connected ? 'Last updated ' + new Date(state.updated).toLocaleString() : '') });
    const panel = el('div', { class: 'stack' });
    const run = (label, fn, primary = false) => el('button', { type: 'button', class: primary ? 'btn primary' : 'btn', text: label,
      onclick: async () => {
        const controls = panel.querySelectorAll('button, input, select');
        controls.forEach(n => { n.disabled = true; });
        try { await fn(); } catch (error) { if (error.name !== 'AbortError') status.textContent = error.message; }
        finally { controls.forEach(n => { n.disabled = false; }); }
      } });
    const install = async config => download(await workspaceInstaller(config), 'KOBO Workspace.mcpb');
    const save = async custom => {
      if (!brain.checked && !select.value) throw new Error('Choose Brain pages or at least one deal.');
      const config = await shareWorkspace({ brain: brain.checked, deals: select.value }, state, custom);
      if (!connected) await install(config);
      await open(connected ? 'Sharing updated.' : 'Open KOBO Workspace.mcpb in Claude Desktop and click Install.');
    };
    panel.append(el('label', {}, brain, ' Brain pages'), el('label', { class: 'field' }, 'Deals to share', select),
      run(connected ? 'Save sharing' : 'Connect and download', () => save(false), true));
    const advanced = el('details', {}, el('summary', { text: 'Advanced' }));
    if (connected) {
      panel.append(run('Download connector again', () => install(state)));
      if (state.folder && state.error) advanced.append(run('Restore folder access', () => save(true)));
    } else if (window.showDirectoryPicker) advanced.append(run('Choose a custom folder', () => save(true)));
    advanced.append(run('Export Brain snapshot', async () => {
      download(await claudeInstaller(getBrain()), 'KOBO Brain.mcpb');
      status.textContent = 'Open KOBO Brain.mcpb to install a one-time copy.';
    }));
    if (state) advanced.append(run(connected ? 'Disconnect' : 'Disconnect old deal connector', async () => open(await stopWorkspace(state.id))));
    panel.append(advanced, status);
    if (state && !connected) panel.prepend(el('p', { text: 'Your old deal connection stays active until you connect this workspace. Then disable KOBO Deal Review in Claude.' }));
    sheet(overlay, { modal: true, title: connected ? 'Manage Claude' : 'Connect Claude',
      intro: 'Claude reads what you select from one local folder. Edits sync automatically.', body: [panel],
      actions: [{ label: 'Done', run: close => close() }] });
  }
  trigger.addEventListener('click', () => open());
}
