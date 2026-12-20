import { Graph } from './graph.js';
import { wordmark } from './mark.js';
import { el } from './ui.js';
import { dotMap } from './dot-links.js';
import { createProfile, MAX_FILES, sourceURL, titleOf } from './brain.js';

const example = {
  company: 'Studio North', name: 'Alex', people: 'Sam, Maya',
  departments: ['Marketing', 'Sales', 'Product'], ai: ['Claude', 'ChatGPT'], tools: ['Slack', 'Notion'],
};

export function setupOnboarding({ create, cancel }) {
  const get = id => document.getElementById(id);
  const form = get('kick-form');
  const sections = [...form.querySelectorAll('section')];
  const preview = new Graph(get('preview'));
  get('preview').inert = true;
  preview.setLocked(true);
  get('intro-brand').append(wordmark());
  const choices = {
    departments: ['Product', 'Engineering', 'Sales', 'Marketing', 'Finance', 'Operations', 'People', 'Legal'],
    ai: ['ChatGPT', 'Claude', 'Copilot', 'Gemini', 'Grok'],
    tools: ['Slack', 'Teams', 'Notion', 'Google Workspace', 'Microsoft 365'],
    storage: ['Google Drive', 'Dropbox', 'OneDrive', 'iCloud'],
  };
  for (const [name, values] of Object.entries(choices)) {
    const group = get('k-' + name);
    for (const value of values) {
      group.append(el('label', {}, el('input', { type: 'checkbox', name, value }), value));
    }
    const label = group.parentElement.querySelector('legend').textContent;
    group.after(el('input', { type: 'text', id: 'other-' + name, maxlength: 180,
      placeholder: 'Other (comma-separated)', 'aria-label': 'Other ' + label }));
  }

  let step = 0;
  let previewOnly = false;
  const split = value => value.split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
  function answers() {
    const data = new FormData(form);
    const input = Object.fromEntries(data);
    for (const name of Object.keys(choices)) {
      const field = get('other-' + name);
      const extras = split(field.value);
      input[name] = [...data.getAll(name), ...extras];
    }
    const people = split(input.people || '');
    get('k-people').setCustomValidity(people.length > 150 ? 'Add up to 150 teammates during setup.' : '');
    input.people = people.slice(0, 150).join(',');
    get('k-name').setCustomValidity(input.name.trim() ? '' : 'Enter your name.');
    get('k-website').setCustomValidity(input.website.trim() && !sourceURL(input.website)
      ? 'Enter a website like example.com.' : '');
    return input;
  }

  function paint(input) {
    let sample;
    try { sample = createProfile(input); }
    catch (error) {
      if (error.message !== 'brain_full') throw error;
      get('setup-error').textContent = 'Choose fewer items. Your Brain can hold up to ' + MAX_FILES + ' pages.';
      get('setup-error').hidden = false;
      return false;
    }
    get('setup-error').hidden = true;
    get('preview-label').textContent = input === example ? 'Example · Studio North' : sample.company || 'Your Brain';
    const { edges, parents } = dotMap(sample, { pages: new Map(), edges: [] });
    preview.set(Object.keys(sample.files), edges, { parents, noteTitle: path => titleOf(sample, path) });
  }

  function showStep(index) {
    step = index;
    sections.forEach((section, i) => { section.hidden = i !== index; });
    get('step-label').textContent = (previewOnly ? 'Preview · ' : '') + 'Step ' + (index + 1) + ' of ' + sections.length;
    form.querySelectorAll('.step-track i').forEach((bar, i) => bar.classList.toggle('filled', i <= index));
    get('kick-next').textContent = index === sections.length - 1 ? (previewOnly ? 'Finish preview' : 'Create Brain') : 'Continue';
    sections[index].querySelector('input').focus({ preventScroll: true });
    get('first-run').scrollTop = 0;
    paint(answers());
  }

  function start(dryRun) {
    previewOnly = dryRun;
    get('exit-preview').hidden = !previewOnly;
    if (previewOnly) form.reset();
    get('setup-ready').querySelector('h1').textContent = previewOnly ? 'Your preview is ready.' : 'Your Brain is ready.';
    get('welcome').hidden = true;
    get('kickoff').hidden = false;
    get('setup-ready').hidden = true;
    form.hidden = false;
    showStep(0);
  }
  function finish() {
    form.reset();
    get('kickoff').hidden = true;
    get('exit-preview').hidden = true;
    sync();
    if (previewOnly) get('settings').focus();
    else get('graph').focus({ preventScroll: true });
    previewOnly = false;
  }
  get('start-own').onclick = () => start(false);
  get('preview-setup').onclick = () => {
    get('preferences').close();
    start(true);
  };
  get('exit-preview').onclick = finish;
  get('kick-back').onclick = () => {
    if (step) return showStep(step - 1);
    if (previewOnly) return finish();
    get('kickoff').hidden = true;
    cancel();
    get('start-own').focus();
  };
  form.oninput = () => paint(answers());
  form.onsubmit = async event => {
    event.preventDefault();
    const input = answers();
    for (const field of sections[step].querySelectorAll('input')) if (!field.reportValidity()) return;
    if (paint(input) === false) return;
    if (step < sections.length - 1) return showStep(step + 1);
    get('kick-next').disabled = get('kick-back').disabled = true;
    try {
      if (!previewOnly && await create(createProfile(input)) === false) return;
      form.hidden = true;
      get('setup-ready').hidden = false;
      get('open-brain').textContent = previewOnly ? 'Back to my Brain' : 'Open Brain';
      get('open-brain').focus();
      const dots = get('preview').querySelectorAll('.node');
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !document.body.classList.contains('motion-paused')) {
        dots.forEach((node, i) => node.animate([{ opacity: 0 }, { opacity: 1 }],
          { duration: 330, delay: Math.min(i * 65, 700), fill: 'backwards' }));
      }
    } finally { get('kick-next').disabled = get('kick-back').disabled = false; }
  };
  get('open-brain').onclick = finish;
  function sync() {
    const visible = !get('welcome').hidden || !get('kickoff').hidden;
    for (const selector of ['.side', '.stage-top', '#graph', '#wiki', '#deals', '#trust']) {
      document.querySelector(selector).inert = visible;
    }
    if (!visible) preview.set([], []);
    else if (!get('welcome').hidden) paint(example);
  }
  const observer = new MutationObserver(sync);
  for (const id of ['welcome', 'kickoff']) observer.observe(get(id), { attributeFilter: ['hidden'] });
  sync();
}
