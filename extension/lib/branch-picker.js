import { el } from './ui.js';
import { groups } from './share.js';

// Same review control on both sides. A branch checkbox selects every dot in its group.
export function branchPicker(items) {
  const panel = el('div',{class:'branch-picker'});
  const selected = new Set(items.map(item => item.id));
  const controls = [];
  const refresh = () => {
    for (const {toggle, rows} of controls) {
      let count = 0;
      for (const [id, input] of rows) {
        input.checked = selected.has(id);
        if (input.checked) count++;
      }
      toggle.checked = count === rows.size;
      toggle.indeterminate = count > 0 && !toggle.checked;
    }
    panel.dispatchEvent(new Event('selection'));
  };
  function choose(id,on) { if (on) selected.add(id); else selected.delete(id); }
  for (const [name, members] of groups(items)) {
    const rows = new Map();
    const toggle = el('input',{type:'checkbox', 'aria-label':'Select branch ' + name, onchange:() => {
      for (const item of members) choose(item.id,toggle.checked);
      refresh();
    }});
    const group = el('section',{},el('label',{class:'branch-heading'},toggle,el('strong',{text:name}),el('span',{text:members.length})));
    for (const item of members) {
      const input = el('input',{type:'checkbox','aria-label':item.title,onchange:() => { choose(item.id,input.checked); refresh(); }});
      rows.set(item.id,input);
      const body = el('details',{},el('summary',{text:item.title}));
      for (const value of [item.text,item.quote,item.date,item.url]) {
        if (value) body.append(el('p',{text:value,dir:'auto'}));
      }
      if (!body.querySelector('p')) body.append(el('p',{text:'Title only'}));
      group.append(el('div',{class:'branch-row'},input,body));
    }
    controls.push({toggle, rows});
    panel.append(group);
  }
  refresh();
  return {panel,selected};
}
