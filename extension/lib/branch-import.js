import { changeBrain, load } from './brain.js';
import { el, sheet } from './ui.js';
import { fromScan, record } from './trust.js';
import { readBranch, planBranch, addBranch } from './branch-file.js';
import { branchPicker } from './branch-picker.js';

export async function reviewBranch(file, overlay, done) {
  const data = await readBranch(file);
  const brain = await load();
  const {panel,selected} = branchPicker(data.items);
  const status = el('p',{class:'branch-summary',role:'status'});
  const error = el('p',{class:'branch-summary',role:'alert'});
  const findings = fromScan(data.findings);
  const scan = findings.length ? el('p',{class:'branch-summary',text:
    'Scan removed ' + findings.length + ' flagged item' + (findings.length === 1 ? '' : 's') + '. Review the cleaned text below.'}) : null;
  let saving = false;
  sheet(overlay,{ modal:true, title:'Import branches',
    intro:(data.author ? 'Shared by ' + data.author + '. ' : '') + 'Choose what to add. Existing notes and deals stay in place.',
    body:[scan,panel,status,error].filter(Boolean),
    actions:[{label:'Cancel',run:close => { if (!saving) close(); }},
      {label:'Add to Brain',primary:true,run:async close => {
        if (saving || !selected.size) return;
        saving = true;
        const chosen = new Set(selected);
        submit.disabled = true;
        let saved;
        try {
          saved = await changeBrain(current => addBranch(current,data,chosen));
        } catch (e) {
          saving = false;
          submit.disabled = false;
          error.textContent = e.message || 'Couldn’t save. Check the available space and try again.';
          return;
        }
        close();
        done(saved);
        await record({source:'import', title:'KOBO branches', origin:file.name, found:findings.length,
          decision:'Added ' + saved.result.added + ' dots', findings});
      }}] });
  const submit = overlay.querySelector('button.primary');
  function update() {
    const plan = planBranch(brain,data,selected);
    const added = plan.additions.length;
    const notes = plan.additions.filter(a => a.item.key).length;
    const titles = added - notes;
    const existing = selected.size - notes;
    const links = data.edges.filter(([a,b]) => selected.has(a) && selected.has(b)).length;
    const tooMany = added > plan.room;
    submit.disabled = saving || !added || tooMany;
    error.textContent = tooMany ? 'Room for ' + plan.room + ' more dots. Choose fewer.' : '';
    status.textContent = !selected.size ? 'Choose at least one dot.' :
      !added ? 'Already in your Brain.' : notes + (notes === 1 ? ' new note' : ' new notes') +
      (titles ? ' · ' + titles + (titles === 1 ? ' branch title' : ' branch titles') : '') + ' · ' + links + (links === 1 ? ' link' : ' links') +
      (existing ? ' · ' + existing + ' already here' : '');
  }
  panel.addEventListener('selection',update);
  update();
}
