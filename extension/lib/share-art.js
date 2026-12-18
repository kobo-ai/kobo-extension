import { groups } from './share.js';
import { el } from './ui.js';

const palette = ['#00684c', '#a54825', '#315795', '#784170'];
const ink = '#113a2b';
export const number = n => String(n).padStart(2, '0');
export const color = i => palette[i % palette.length];
const tau = Math.PI * 2;

function fit(ctx, label, width) {
  if (ctx.measureText(label).width <= width) return label;
  let text = label.slice(0, 100);
  while (text && ctx.measureText(text + '…').width > width) text = text.slice(0,-1);
  return text + '…';
}

// The fine-line rings denote editorial groups. Only straight strokes represent saved links.
function diagram(ctx, draft, active, overlay) {
  const all = groups(draft.items);
  const visible = all.slice(0, 4);
  const current = all.find(group => group[1].includes(active));
  if (current && !visible.includes(current)) visible[3] = current;
  const layout = visible.length === 1 ? [[290,220,168]]
    : visible.length === 2 ? [[176,161,123],[404,279,123]]
    : [[156,112,85],[423,112,85],[156,328,85],[423,328,85]];
  const points = new Map();
  const labels = [];
  ctx.save();
  for (const [i, group] of visible.entries()) {
    const [name, items] = group;
    const [x,y,r] = layout[i];
    const c = color(all.indexOf(group));
    ctx.save();
    ctx.translate(x,y);
    ctx.strokeStyle = c;
    ctx.lineWidth = .8;
    for (let j = 0; j < 65; j++) {
      ctx.globalAlpha = .23;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.21, r * .64, j * Math.PI / 65, 0, tau);
      ctx.stroke();
    }
    ctx.globalAlpha = .65;
    ctx.setLineDash([1,4]);
    ctx.beginPath(); ctx.arc(0,0,r*1.27,0,tau); ctx.stroke();
    ctx.restore();
    labels.push({ x,y,r,name,c });
    const dots = items.slice(0,8);
    if (items.includes(active) && !dots.includes(active)) dots[7] = active;
    dots.forEach((item, j) => {
      const angle = j * tau / dots.length - Math.PI / 2 + (i % 2 ? .54 : -.36);
      points.set(item.id, { x: x + r * Math.cos(angle), y: y + r * Math.sin(angle), c, item });
    });
  }
  ctx.lineWidth = 1.25;
  for (const [a,b] of draft.edges) {
    const p = points.get(a), q = points.get(b);
    if (!p || !q) continue;
    ctx.strokeStyle = p.c;
    ctx.globalAlpha = p.item === active || q.item === active ? .8 : .3;
    ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.lineTo(q.x,q.y); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const {x,y,r,name,c} of labels) {
    ctx.fillStyle = '#fffef9';
    ctx.beginPath(); ctx.arc(x,y,r*.61,0,tau); ctx.fill();
    ctx.fillStyle = c;
    ctx.font = '700 ' + (r < 90 ? 16 : 22) + 'px "Space Grotesk"';
    ctx.fillText(fit(ctx,name,r*1.16),x,y);
  }
  for (const { x,y,c,item } of points.values()) {
    const num = number(draft.items.indexOf(item)+1);
    if (overlay) {
      const btn = el('button', { text: num, title: item.title, 'aria-label': num + ' · ' + item.title,
        'aria-pressed': active === item, onclick: () => overlay.onPick(item) });
      btn.style.left = x / 5.8 + '%';
      btn.style.top = y / 4.4 + '%';
      btn.style.setProperty('--accent',c);
      overlay.element.append(btn);
    } else {
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(x,y,17,0,tau); ctx.fill();
      ctx.fillStyle = 'white';
      ctx.font = '600 14px Inter';
      ctx.fillText(num,x,y);
    }
  }
  ctx.restore();
}

export function mapView(draft, active, onPick) {
  const canvas = el('canvas', { width: 1160, height: 880, 'aria-hidden': 'true' });
  const element = el('div', { class: 'map', role: 'group', 'aria-label': 'Explore notes by number' }, canvas);
  const ctx = canvas.getContext('2d');
  ctx.scale(2,2);
  diagram(ctx,draft,active,{element,onPick});
  return element;
}

function wrap(ctx, text, width) {
  const lines = [];
  for (const word of text.split(/\s+/)) {
    const last = lines.at(-1);
    if (last && ctx.measureText(last + ' ' + word).width <= width) lines[lines.length-1] += ' ' + word;
    else lines.push(fit(ctx, word, width));
  }
  if (lines.length === 2) {
    const words = lines[0].split(' ');
    const last = words.pop();
    const first = words.join(' '), second = last + ' ' + lines[1];
    if (first && ctx.measureText(second).width < ctx.measureText(lines[0]).width) return [first,second];
  }
  return lines;
}

export async function drawCard(canvas, draft) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fffef9';
  ctx.fillRect(0,0,1200,630);
  ctx.fillStyle = ink;
  ctx.font = '700 32px "Space Grotesk"';
  ctx.fillText('K',58,80);
  const logo = new Image();
  logo.src = 'icons/icon-128.png';
  await logo.decode();
  ctx.drawImage(logo,78,52,32,32);
  ctx.fillText('BO',110,80);
  ctx.fillStyle = '#345e50';
  ctx.font = '400 17px "JetBrains Mono"';
  ctx.fillText('RESEARCH NOTES',58,164);
  ctx.fillStyle = ink;
  let size = 76, lines;
  do {
    ctx.font = size + 'px Georgia, serif';
    lines = wrap(ctx,draft.title,530);
    if (lines.length * size <= 303 || size <= 34) break;
    size -= 2;
  } while (true);
  const maxLines = Math.floor(303 / size);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines-1] = fit(ctx,lines[maxLines-1] + '…',530);
  }
  lines.forEach((line,i) => ctx.fillText(line,54,192+(i+.8)*size));
  if (draft.intro && lines.length * size <= 180) {
    ctx.fillStyle = '#40584c';
    ctx.font = '400 21px Inter';
    const intro = wrap(ctx,draft.intro,510);
    if (intro.length > 3) intro[2] = fit(ctx,intro[2] + '…',510);
    intro.slice(0,3).forEach((line,i) => ctx.fillText(line,58,222 + lines.length * size + i * 31));
  }
  ctx.save(); ctx.translate(595,80); diagram(ctx,draft,null); ctx.restore();
  ctx.fillStyle = '#bfcfc1'; ctx.fillRect(58,523,1084,1);
  ctx.fillStyle = ink;
  ctx.font = '600 22px Inter';
  ctx.fillText(fit(ctx,draft.author || 'Made with KOBO',600),58,582);
  ctx.textAlign = 'right';
  ctx.font = '400 18px "JetBrains Mono"';
  const sources = new Set(draft.items.map(i => i.url).filter(Boolean)).size;
  ctx.fillText(draft.items.length + (draft.items.length === 1 ? ' NOTE' : ' NOTES') + '   /   ' +
    sources + (sources === 1 ? ' SOURCE' : ' SOURCES'),1142,582);
  ctx.textAlign = 'left';
}
