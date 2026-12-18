import { native, env } from './bridge.js';
import { STATUS_KEY } from '../../extension/lib/deal-folder.js';
import { workspaceData } from '../../extension/lib/workspace-data.js';

export async function shareWorkspace(scope,previous) {
  const config = {kind:'workspace',id:previous?.id || crypto.randomUUID(),file:env.connector,scope,updated:Date.now()};
  const json = await workspaceData(config);
  await chrome.storage.local.set({[STATUS_KEY]:config});
  await native('publish',{json});
  return config;
}
export async function stopWorkspace(id) {
  const config = (await chrome.storage.local.get(STATUS_KEY))[STATUS_KEY];
  if (config?.id !== id) throw Error('Reopen Manage Claude and try again.');
  await native('disconnect');
  await chrome.storage.local.remove(STATUS_KEY);
  return 'Disconnected. The local Claude copy was removed.';
}
