// Runs inside the page, once, when the user chooses "Save to KOBO brain".
// Reads the marked passage and separates what a person can see from what is hidden by styling.
// Returns { ok, text, hidden: [{ reason, text }] }. Nothing is changed on the page and nothing is sent anywhere.
(() => {
  try {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return { ok: false };
    const range = sel.getRangeAt(0);
    const parse = (c) => { const m = /^rgba?\(([^)]+)\)$/.exec(String(c).trim()); if (!m) return null; const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat); return p.length < 3 || p.some(Number.isNaN) ? null : { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const background = (el) => {
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') return null; // cannot judge text over an image or gradient
        const c = parse(cs.backgroundColor);
        if (c && c.a > 0.5) return c;
        if (!c && cs.backgroundColor !== 'transparent') return null;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    };
    const cache = new Map();
    const reason = (el) => {
      if (cache.has(el)) return cache.get(el);
      let why = '';
      const own = getComputedStyle(el);
      if (own.visibility === 'hidden' || own.visibility === 'collapse') why = 'visibility: hidden';
      const size = parseFloat(own.fontSize);
      if (!why && size < 5) why = `font size ${Math.round(size * 10) / 10}px`;
      if (!why && parseFloat(own.textIndent) <= -500) why = 'pushed off-screen';
      if (!why && !/text/.test(own.webkitBackgroundClip || own.backgroundClip || '')) {
        const fg = parse(own.color), fill = parse(own.webkitTextFillColor);
        const drawnByShadow = own.textShadow && own.textShadow !== 'none';
        if (!drawnByShadow && ((fg && fg.a <= 0.05) || (fill && fill.a <= 0.05))) why = 'transparent text';
        else if (fg) { const bg = background(el); if (bg && contrast(fg, bg) < 1.25) why = 'text colour matches the background'; }
      }
      // display:none anywhere above wins, so the reason names the real cause.
      for (let n = el; !why && n && n.nodeType === 1; n = n.parentElement) if (getComputedStyle(n).display === 'none') why = 'display: none';
      // Closed <details>: everything except its summary is collapsed.
      const closed = !why && el.closest('details:not([open])');
      if (closed) { const summary = closed.querySelector(':scope > summary'); if (!summary || !summary.contains(el)) why = 'collapsed section'; }
      let opacity = 1;
      for (let n = el; !why && n && n.nodeType === 1; n = n.parentElement) {
        const cs = n === el ? own : getComputedStyle(n);
        if (cs.contentVisibility === 'hidden') why = 'content-visibility: hidden';
        else if (/opacity\(\s*0(\.0+)?%?\s*\)/.test(cs.filter || '')) why = 'opacity 0';
        else if (/^matrix\(0, 0, 0, 0,|^matrix3d\(0, 0, 0, 0, 0, 0, 0, 0,/.test(cs.transform || '') || /^scale\(0\)/.test(cs.scale || '') || cs.scale === '0') why = 'scaled to nothing';
        else if (/circle\(\s*0(px|%)?(\s|\))|ellipse\(\s*0(px|%)?\s+0/.test(cs.clipPath || '')) why = 'clipped to nothing';
        opacity *= parseFloat(cs.opacity);
        if (!why && opacity <= 0.05) why = 'opacity 0';
        if (!why && cs.position !== 'static') {
          const box = n.getBoundingClientRect();
          if (box.width + box.height > 0 && (box.right + scrollX < 0 || box.bottom + scrollY < 0 || box.left + scrollX > Math.max(document.documentElement.scrollWidth, innerWidth) + 50)) why = 'positioned off-screen';
        }
        if (!why && (cs.overflow !== 'visible' || cs.clipPath !== 'none' || (cs.clip && cs.clip !== 'auto'))) {
          const box = n.getBoundingClientRect();
          if (box.width <= 1.5 || box.height <= 1.5) why = 'clipped to nothing';
          else if (/inset\(\s*(50|100)%/.test(cs.clipPath)) why = 'clipped to nothing';
        }
      }
      cache.set(el, why);
      return why;
    };
    const blockOf = (el) => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const d = getComputedStyle(n).display; if (!d.startsWith('inline') && d !== 'contents') return n; } return document.body; };
    const root = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let visible = '', lastBlock = null, seen = 0; const hidden = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      // The saved passage is capped at 4000 characters; stop reading well after that instead of walking a whole long page.
      if (visible.length > 6000 || ++seen > 20000) break;
      if (range.comparePoint(node, 0) > 0) break;
      if (!range.intersectsNode(node)) continue;
      const parent = node.parentElement;
      if (!parent || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA)$/.test(parent.tagName)) continue;
      let text = node.data;
      if (node === range.endContainer) text = text.slice(0, range.endOffset);
      if (node === range.startContainer) text = text.slice(range.startOffset);
      if (!text) continue;
      const why = text.trim() ? reason(parent) : '';
      if (why) {
        const last = hidden[hidden.length - 1];
        if (last && last.reason === why && last.block === blockOf(parent)) last.text += text; else if (hidden.length < 20) hidden.push({ reason: why, text, block: blockOf(parent) });
        continue;
      }
      const block = blockOf(parent);
      if (lastBlock && block !== lastBlock && visible && !visible.endsWith('\n')) visible += '\n';
      lastBlock = block; visible += text;
    }
    const tidy = (s) => s.replace(/[ \t\r\f\v]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return { ok: true, text: tidy(visible).slice(0, 4000), hidden: hidden.map((h) => ({ reason: h.reason, text: tidy(h.text).slice(0, 500) })).filter((h) => h.text) };
  } catch (error) {
    return { ok: false };
  }
})();
