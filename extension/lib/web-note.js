import * as B from './brain.js';
import { dealIndex } from './deal-wiki.js';
import { connectDots } from './dot-links.js';

export function addWebNote(next, deals, { details, parent, peers, topicName, forceRoot }) {
  const index = dealIndex(deals);
  const targets = parent ? [parent, ...peers] : peers;
  if (targets.some(p => !Object.hasOwn(next.files, p) && !index.pages.has(p))) throw new Error('missing_dot');
  // Keep references to deal records out of the Markdown and Drive copies.
  const pages = targets.filter(p => Object.hasOwn(next.files, p));
  const external = peers.filter(p => index.pages.has(p));
  const path = B.capture(next, { ...details, links: pages, separate: Boolean(parent || forceRoot) });
  const topic = topicName ? B.linkTopic(next, topicName, [path]) : null;
  if (parent) connectDots(next, index, parent, [path], true);
  else if (forceRoot) (next.branches ||= []).push([path, 'README.md']);
  if (external.length) connectDots(next, index, path, external);
  return { path, topic };
}
