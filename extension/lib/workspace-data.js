import { load } from './brain.js';
import { brainPages } from './claude.js';
import { callBrief, currentStage, loadDeals } from './deals.js';

export async function workspaceData({ id, scope, disconnected }) {
  const files = scope.brain ? brainPages(await load()) : null;
  const shared = scope.deals ? (await loadDeals()).filter(d => scope.deals === 'all' || scope.deals === d.id) : [];
  const deals = shared.map(d => ({ id: d.id, name: d.name, stage: currentStage(d).name, brief: callBrief(d) }));
  return JSON.stringify({ format: 'kobo-workspace-v1', id, files, deals, disconnected });
}
