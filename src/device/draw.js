// Process drawings as plain SVG, coloured by the page's own CSS.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function wrap(text, width) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last && last.length + word.length + 1 > width) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines;
}
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}\u2026` : s);
const lines = (rows, x, y, cls = '') => rows.map((r, i) =>
  `<text class="${cls}" x="${x}" y="${y + (i - (rows.length - 1) / 2) * 17 + 5}" text-anchor="middle">${esc(r)}</text>`).join('');
const marker = (id) => `<defs><marker id="${id}" viewBox="0 0 8 8" refX="7" refY="4" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" class="tip"/></marker></defs>`;

/** Today: one box per tool, arcs for the moves between them. Thicker means more often. */
export function todayMap(map, id, time) {
  const W = 138;
  const GAP = 52;
  const n = map.nodes.length;
  const width = n * W + (n - 1) * GAP + 8;
  const index = new Map(map.nodes.map((p, i) => [p.place, i]));
  const arcs = map.links.map((l) => ({ count: l.count, ends: l.between.map((p) => index.get(p)).sort((a, b) => a - b) }));
  const far = arcs.filter(({ ends: [a, b] }) => b - a > 1).sort((x, y) => (x.ends[1] - x.ends[0]) - (y.ends[1] - y.ends[0]));
  const top = 16 + far.length * 30;
  const max = Math.max(1, ...arcs.map((a) => a.count));
  const mid = (i) => 4 + i * (W + GAP) + W / 2;
  const thick = (c) => (1.5 + (c / max) * 3).toFixed(1);
  const draw = arcs.map(({ ends: [a, b], count }) => {
    if (b - a === 1) {
      const y = top + 34;
      const x1 = mid(a) + W / 2 + 4;
      const x2 = mid(b) - W / 2 - 4;
      return `<path class="move" d="M${x1} ${y}H${x2}" stroke-width="${thick(count)}"/><text class="count" x="${(x1 + x2) / 2}" y="${y - 10}" text-anchor="middle">${count}\u00d7</text>`;
    }
    const row = far.findIndex((f) => f.ends[0] === a && f.ends[1] === b);
    const y = top - 18 - row * 30;
    // Spread the feet, so arcs that share a box do not run on top of each other.
    const x1 = mid(a) + 14 + row * 14;
    const x2 = mid(b) - 14 - row * 14;
    return `<path class="move" d="M${x1} ${top - 2}V${y}H${x2}V${top - 2}" stroke-width="${thick(count)}"/><rect class="gapfill" x="${(x1 + x2) / 2 - 24}" y="${y - 9}" width="48" height="18"/><text class="count" x="${(x1 + x2) / 2}" y="${y + 5}" text-anchor="middle">${count}\u00d7</text>`;
  }).join('');
  const boxes = map.nodes.map((p, i) => `<g><title>${esc(p.place)}</title><rect class="${p.own ? 'box' : 'box outside'}" x="${mid(i) - W / 2}" y="${top}" width="${W}" height="68" rx="6"/>` +
    `<text class="strong" x="${mid(i)}" y="${top + 29}" text-anchor="middle">${esc(clip(p.place, 18))}</text>` +
    `<text class="quiet" x="${mid(i)}" y="${top + 50}" text-anchor="middle">${p.own ? `${time(p.secs / 3600)}, ${p.visits} visits` : 'feeds in or out'}</text></g>`).join('');
  const label = `Today: ${map.nodes.map((p) => p.place).join(', ')}. ${map.links.map((l) => `${l.count} moves between ${l.between.join(' and ')}`).join('. ')}`;
  return `<div class="draw"><svg role="img" aria-label="${esc(label)}" width="${width}" height="${top + 74}" viewBox="0 0 ${width} ${top + 74}">${marker(id)}${draw.replace(/class="move"/g, `class="move" marker-start="url(#${id})" marker-end="url(#${id})"`)}${boxes}</svg></div>`;
}

const LANES = [['you', 'You'], ['ai', 'AI'], ['tools', 'Tools']];

/** The new design as a swimlane: who does each step, left to right. */
export function flowMap(flow, id) {
  const LEFT = 64;
  const COL = 141;
  const BOX = 120;
  const LANE = 96;
  const width = LEFT + flow.length * COL;
  const x = (i) => LEFT + i * COL + COL / 2;
  const y = (lane) => LANES.findIndex(([k]) => k === lane) * LANE + LANE / 2;
  const lanes = LANES.map(([, name], i) => `<rect class="lane${i % 2 ? ' odd' : ''}" x="0" y="${i * LANE}" width="${width}" height="${LANE}"/><text class="quiet" x="14" y="${i * LANE + LANE / 2 + 5}">${name}</text>`).join('');
  const half = (step) => (step.startsWith('?') ? 62 : BOX / 2);
  const arrows = flow.slice(1).map(([lane, step], i) => {
    const [fromLane, fromStep] = flow[i];
    const x1 = x(i) + half(fromStep);
    const x2 = x(i + 1) - half(step) - 1;
    const turn = (x1 + x2) / 2;
    return `<path class="flow" marker-end="url(#${id})" d="M${x1} ${y(fromLane)}H${turn}V${y(lane)}H${x2}"/>`;
  }).join('');
  const boxes = flow.map(([lane, raw], i) => {
    const ask = raw.startsWith('?');
    const step = ask ? raw.slice(1) : raw;
    const cy = y(lane);
    const shape = ask
      ? `<path class="ask" d="M${x(i) - 62} ${cy}L${x(i) - 44} ${cy - 34}H${x(i) + 44}L${x(i) + 62} ${cy}L${x(i) + 44} ${cy + 34}H${x(i) - 44}Z"/>`
      : `<rect class="box ${lane}" x="${x(i) - BOX / 2}" y="${cy - 32}" width="${BOX}" height="64" rx="6"/>`;
    return shape + lines(wrap(step, 14), x(i), cy, lane === 'ai' ? 'onai' : '');
  }).join('');
  const label = `New design: ${flow.map(([l, s]) => `${LANES.find(([k]) => k === l)[1]}: ${s.replace('?', '')}`).join(', then ')}`;
  return `<div class="draw"><svg role="img" aria-label="${esc(label)}" width="${width}" height="${LANE * 3}" viewBox="0 0 ${width} ${LANE * 3}">${marker(id)}${lanes}${arrows}${boxes}</svg></div>`;
}
