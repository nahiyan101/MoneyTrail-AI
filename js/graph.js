/* Draws one case as an SVG money map. Arrows show direction, labels show order and amount. */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  };
  const tk = n => '৳' + Math.round(n).toLocaleString('en-IN');

  function layout(kase, txs, W, H) {
    const pos = new Map(); const cx = W / 2; const cy = H / 2; const R = Math.min(W, H) / 2 - 60;
    const order = []; for (const t of txs) for (const a of [t.from, t.to]) if (!order.includes(a)) order.push(a);
    if (kase.type === 'passthrough') {
      order.forEach((a, i) => pos.set(a, { x: 70 + i * (W - 140) / Math.max(1, order.length - 1), y: cy }));
    } else if (kase.type === 'cycle') {
      order.forEach((a, i) => { const ang = -Math.PI / 2 + i * 2 * Math.PI / order.length; pos.set(a, { x: cx + R * Math.cos(ang), y: cy + R * Math.sin(ang) }); });
    } else {
      const others = order.filter(a => a !== kase.primary);
      pos.set(kase.primary, { x: cx, y: cy });
      others.forEach((a, i) => { const ang = -Math.PI / 2 + i * 2 * Math.PI / others.length; pos.set(a, { x: cx + R * Math.cos(ang), y: cy + R * Math.sin(ang) }); });
    }
    return pos;
  }

  function draw(container, kase, txs) {
    const W = 760; const H = kase.type === 'passthrough' ? 240 : 460;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Money map for case ${kase.id}: ${txs.length} transactions between ${kase.accounts.length} accounts. The table below lists them.` });
    const defs = el('defs', {});
    const mk = el('marker', { id: 'arr', viewBox: '0 0 10 10', refX: 10, refY: 5, markerWidth: 8, markerHeight: 8, orient: 'auto-start-reverse' });
    mk.appendChild(el('path', { d: 'M0 0 L10 5 L0 10 z', fill: '#c2361f' })); defs.appendChild(mk); svg.appendChild(defs);
    const pos = layout(kase, txs, W, H); const NR = 30;
    const pairCount = new Map();
    txs.forEach((t, i) => {
      const a = pos.get(t.from); const b = pos.get(t.to); if (!a || !b) return;
      const key = t.from + '>' + t.to; const k = pairCount.get(key) || 0; pairCount.set(key, k + 1);
      const dx = b.x - a.x; const dy = b.y - a.y; const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len; const uy = dy / len; const off = 18 + k * 16;
      const x1 = a.x + ux * NR; const y1 = a.y + uy * NR; const x2 = b.x - ux * (NR + 4); const y2 = b.y - uy * (NR + 4);
      const mx = (x1 + x2) / 2 - uy * off; const my = (y1 + y2) / 2 + ux * off;
      svg.appendChild(el('path', { d: `M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}`, fill: 'none', stroke: '#c2361f', 'stroke-width': 2.5, 'marker-end': 'url(#arr)' }));
      const lx = (x1 + 2 * mx + x2) / 4; const ly = (y1 + 2 * my + y2) / 4;
      const g = el('g', {});
      const label = `${i + 1}. ${tk(t.amount)}`;
      g.appendChild(el('rect', { x: lx - label.length * 3.6 - 4, y: ly - 10, width: label.length * 7.2 + 8, height: 18, rx: 3, fill: '#fffaf0', stroke: '#181410', 'stroke-width': 1 }));
      g.appendChild(el('text', { x: lx, y: ly + 3, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono, monospace', 'font-size': 11, fill: '#181410' }, label));
      svg.appendChild(g);
    });
    for (const [acct, p] of pos) {
      const main = acct === kase.primary;
      svg.appendChild(el('circle', { cx: p.x + 3, cy: p.y + 3, r: NR, fill: '#181410' }));
      svg.appendChild(el('circle', { cx: p.x, cy: p.y, r: NR, fill: main ? '#c2361f' : '#fffaf0', stroke: '#181410', 'stroke-width': 2 }));
      svg.appendChild(el('text', { x: p.x, y: p.y + 4, 'text-anchor': 'middle', 'font-family': 'IBM Plex Mono, monospace', 'font-size': acct.length > 7 ? 9 : 11, 'font-weight': 600, fill: main ? '#fff' : '#181410' }, acct.length > 10 ? acct.slice(0, 9) + '…' : acct));
    }
    container.replaceChildren(svg);
  }
  root.Graph = { draw };
})(this);
