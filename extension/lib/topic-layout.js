// A note can belong to several topics. Give it one position but draw every membership.
export function topicGroups(topics, edges, pages, branches = new Map()) {
  const members = new Map(topics.map(({ path }) => [path, []]));
  const owners = new Map();
  for (const [a, b] of edges) {
    const topic = members.has(a) ? a : b;
    const note = topic === a ? b : a;
    if (!members.has(topic) || members.has(note) || note === 'README.md' || pages?.has(note)) continue;
    // A cross-link to a topic must not pull a moved dot back to its old group.
    if (branches.has(note) && branches.get(note) !== topic) continue;
    if (!owners.has(note) || topic < owners.get(note)) owners.set(note, topic);
  }
  for (const [note, topic] of owners) members.get(topic).push(note);
  return [...members].filter(([, notes]) => notes.length).sort(([a], [b]) => a.localeCompare(b))
    .map(([topic, notes]) => ({ topic, notes: notes.sort() }));
}

export function topicLayout(groups, width, height) {
  const slots = new Map();
  const bounds = [];
  if (!groups.length) return { slots, bounds };
  const narrow = width < 610;
  const columns = narrow ? 1 : 2;
  const rows = Math.ceil(groups.length / columns);
  // On phones, give a single topic the lower half, below the central Brain node.
  const top = narrow && rows === 1 ? height * .65 : height * .17;
  const bottom = height - Math.min(42, height * .09);
  const band = (bottom - top) / rows;
  for (const [i, { topic, notes }] of groups.entries()) {
    const outward = !narrow && i % 2 === 0 ? -1 : 1;
    const rootX = narrow ? width * .16 : width / 2 + outward * Math.max(92, width * .14);
    const rootY = top + (Math.floor(i / columns) + .5) * band;
    slots.set(topic, { x: rootX, y: rootY });
    const depth = narrow ? width * .19 : Math.min(110, width * .11);
    const maxRows = Math.max(2, Math.floor(band / 24));
    const xs = [rootX], ys = [rootY];
    const lanes = Math.ceil(notes.length / maxRows);
    const rowsPerLane = Math.ceil(notes.length / lanes);
    for (const [j, path] of notes.entries()) {
      const lane = Math.floor(j / rowsPerLane);
      const n = Math.min(rowsPerLane, notes.length - lane * rowsPerLane);
      const row = j % rowsPerLane;
      const t = n === 1 ? 0 : 2 * row / (n - 1) - 1;
      const span = Math.min(Math.max(0, band - 22), (n - 1) * (narrow ? 29 : 38));
      const extra = lane * Math.min(35, (narrow ? width * .45 : width * .14) / lanes);
      const x = rootX + outward * (depth * (1 - .18 * t * t) + extra);
      const y = rootY + t * span / 2;
      const labelWidth = outward < 0 ? x - 18 : width - x - 18;
      slots.set(path, { x, y, outward, labelWidth: lane === lanes - 1 ? labelWidth : 0 });
      xs.push(x); ys.push(y);
    }
    bounds.push({
      left: outward < 0 ? 0 : Math.min(...xs) - 16,
      right: outward > 0 ? width : Math.max(...xs) + 16,
      top: Math.min(...ys) - 14, bottom: Math.max(...ys) + 20,
    });
  }
  return { slots, bounds };
}
