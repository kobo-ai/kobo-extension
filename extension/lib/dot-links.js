// The map is independent of file paths. A dot has one place in the tree and
// any number of peers. Links to deals stay outside Markdown and Drive.
import { links, isTopic } from './brain.js';

const key = (a, b) => a < b ? a + '|' + b : b + '|' + a;

export function dotMap(brain, index) {
  const paths = new Set([...Object.keys(brain.files), ...index.pages.keys()]);
  paths.delete('README.md');
  const native = [...links(brain), ...index.edges];
  const edges = [...native];
  const seen = new Set(native.map(([a,b]) => key(a,b)));
  const connections = [];
  for (const [a,b] of brain.connections || []) {
    if (!paths.has(a) || !paths.has(b) || a === b || seen.has(key(a,b))) continue;
    seen.add(key(a,b));
    edges.push([a,b]);
    connections.push([a,b]);
  }
  const parents = new Map();
  // An explicit choice of Brain outranks inferred topic and category links.
  const roots = new Set();
  const place = (child, parent) => {
    if (!paths.has(child) || !paths.has(parent) || parents.has(child) || roots.has(child)) return false;
    for (let p = parent; p; p = parents.get(p)) if (p === child) return false;
    parents.set(child, parent);
    return true;
  };
  const branches = [];
  for (const [child, parent] of brain.branches || []) {
    if (parent === 'README.md' && paths.has(child) && !parents.has(child) && !roots.has(child)) {
      roots.add(child);
      if (!seen.has(key(child, parent))) edges.push([parent, child]);
      branches.push([child, parent]);
    } else if (place(child, parent)) {
      branches.push([child, parent]);
      if (!seen.has(key(child, parent))) {
        edges.push([parent, child]);
        seen.add(key(child, parent));
      }
    }
  }
  // Old workspaces have Markdown links but no explicit placement. Prefer the
  // owning group over other references, regardless of the order of the files.
  for (const page of index.pages.values()) if (page.parent) place(page.path, page.parent);
  const candidates = [];
  for (const [a,b] of native) {
    if (!paths.has(a) || !paths.has(b) || index.pages.has(a) || index.pages.has(b)) continue;
    for (const [parent, child] of [[a,b],[b,a]]) {
      if (!child.includes('/') || isTopic(child)) continue;
      if (parent.includes('/') && !isTopic(parent)) continue;
      candidates.push([parent === child.split('/')[0] + '.md' ? 0 : isTopic(parent) ? 1 : 2, parent, child]);
    }
  }
  for (const [,parent,child] of candidates.sort()) place(child, parent);
  return { paths, edges, parents, connections, branches };
}

export function neighbors(edges, path) {
  return edges.flatMap(([a,b]) => a === path ? [b] : b === path ? [a] : []).filter(p => p !== 'README.md');
}

export function connectDots(brain, index, path, targets, nest = false) {
  const map = dotMap(brain, index);
  const linked = new Set(neighbors(map.edges, path));
  const branches = new Map(map.branches);
  const choices = new Set(targets);
  if (!map.paths.has(path) || !choices.size) throw new Error('Choose an existing dot.');
  for (const target of choices) {
    if (!map.paths.has(target) || target === path) throw new Error('A dot changed. Reopen the list.');
    if (nest) {
      for (let p = path; p; p = map.parents.get(p)) {
        if (p === target) throw new Error('A parent cannot go under its own child. Use a regular link instead.');
      }
      branches.set(target, path);
    }
    if (!nest && !linked.has(target)) map.connections.push([path, target]);
  }
  brain.branches = [...branches];
  brain.connections = map.connections;
}

// A move changes only the branch. Keep independent links, including Markdown
// references to the previous parent, and never rewrite the contents of a dot.
export function moveDot(brain, index, child, parent, expected) {
  const map = dotMap(brain, index);
  if (!map.paths.has(child) || map.parents.get(child) !== expected ||
      (parent && parent !== 'README.md' && !map.paths.has(parent))) {
    throw new Error('The map changed. Try moving the dot again.');
  }
  const branches = new Map(map.branches);
  const previous = branches.get(child);
  if (parent && parent !== 'README.md') {
    connectDots(brain, index, parent, [child], true);
  } else {
    // Undo restores implicit placement by removing the explicit override.
    if (parent) branches.set(child, parent);
    else branches.delete(child);
    brain.branches = [...branches];
  }
  return previous;
}
