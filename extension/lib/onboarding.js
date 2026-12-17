import { Graph } from './graph.js';
import { wordmark } from './mark.js';
import { el } from './ui.js';
import { dotMap } from './dot-links.js';
import { createProfile, titleOf } from './brain.js';

const example = {
  company: 'Studio North', name: 'Alex', people: 'Sam, Maya',
  departments: ['Marketing', 'Sales', 'Product'], ai: ['Claude', 'ChatGPT'], tools: ['Slack', 'Google Drive'],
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
    tools: ['Google Drive', 'Slack', 'Teams', 'Notion', 'Google Workspace', 'Microsoft 365', 'iCloud'],
  };
  for (const [name, values] of Object.entries(choices)) {
    for (const value of values) {
      get('k-' + name).append(el('label', {}, el('input', { type: 'checkbox', name, value }), value));
    }
  }

  let step = 0;
  function answers() {
    const data = new FormData(form);
    const input = Object.fromEntries(data);
    for (const name of Object.keys(choices)) input[name] = data.getAll(name);
    return input;
  }

  function paint(input) {
    if (!get('k-people').validity.valid) return;
    const sample = createProfile(input);
    get('preview-label').textContent = input === example ? 'Example · Studio North' : sample.company || 'Your Brain';
    const { edges, parents } = dotMap(sample, { pages: new Map(), edges: [] });
    preview.set(Object.keys(sample.files), edges, { parents, noteTitle: path => titleOf(sample, path) });
  }

  function showStep(index) {
    step = index;
    sections.forEach((section, i) => { section.hidden = i !== index; });
    get('step-label').textContent = 'Step ' + (index + 1) + ' of ' + sections.length;
    form.querySelectorAll('.step-track i').forEach((bar, i) => bar.classList.toggle('filled', i <= index));
    get('kick-next').textContent = index === sections.length - 1 ? 'Create brain' : 'Continue';
    sections[index].querySelector('input').focus();
    paint(answers());
  }

  get('start-own').onclick = () => {
    get('welcome').hidden = true;
    get('kickoff').hidden = false;
    showStep(0);
  };
  get('kick-back').onclick = () => {
    if (step) return showStep(step - 1);
    get('kickoff').hidden = true;
    paint(example);
    cancel();
    get('start-own').focus();
  };
  form.oninput = () => {
    const people = get('k-people');
    const tooMany = people.value.split(/[,;\n]/).filter(name => name.trim()).length > 150;
    people.setCustomValidity(tooMany ? 'Add up to 150 teammates during setup.' : '');
    if (!tooMany) paint(answers());
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (step < sections.length - 1) return showStep(step + 1);
    get('kick-next').disabled = true;
    try {
      if (await create(createProfile(answers())) !== false) form.reset();
    } finally { get('kick-next').disabled = false; }
  };
  const intro = get('first-run');
  function sync() {
    const visible = !get('welcome').hidden || !get('kickoff').hidden;
    for (const selector of ['.side', '.stage-top', '#graph', '#wiki', '#deals', '#trust']) {
      document.querySelector(selector).inert = visible;
    }
    if (!visible) preview.set([], []);
    else if (!get('welcome').hidden) paint(example);
  }
  new MutationObserver(sync).observe(intro, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  sync();
}
