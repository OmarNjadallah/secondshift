// The report as one self-contained page. It names apps and sites, never window titles.

import { readable } from '../build.js';
import { BASIS, PRICE } from './advise.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function time(hours) {
  const m = Math.round(hours * 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
}
/** Savings are estimates, so do not show them to the minute. */
export const roughly = (hours) => time(hours >= 1 ? Math.round(hours * 12) / 12 : hours);
export function money(x) {
  const a = Math.abs(x);
  const text = a >= 10 ? Math.round(a).toLocaleString('en-US') : a.toFixed(2);
  return `${x < 0 && Number(text) !== 0 ? '\u2212' : ''}$${text}`;
}
/** "2h to 5h", or one value when both ends read the same. */
export const range = ([a, b], f) => (f(a) === f(b) ? f(a) : `${f(a)} to ${f(b)}`);

const CSS = `
:root{color-scheme:light;--page:#f4f6f9;--surface:#fff;--ink:#191919;--soft:#5c6470;--line:#dfe3e9;--bar:#257de0}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--page:#101215;--surface:#191919;--ink:#efefef;--soft:#a3a8b0;--line:#30343a;--bar:#338ced}}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:16px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif}
main{max-width:960px;margin:0 auto;padding:48px 24px 72px}
h1{font-size:clamp(28px,5vw,42px);line-height:1.15;margin:0 0 12px;text-wrap:balance;letter-spacing:-.01em}
h2{font-size:21px;margin:52px 0 4px}
p{margin:0 0 12px;max-width:68ch}.soft{color:var(--soft)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-top:28px}
.tile{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:16px 18px}
.tile b{display:block;font-size:25px;line-height:1.25;font-weight:650;margin:2px 0}
.tile span{color:var(--soft);font-size:14px}
.bars{display:grid;grid-template-columns:max-content 1fr;gap:10px 16px;margin-top:18px;align-items:center}
.track{display:flex;align-items:center;gap:10px}
.fill{height:18px;background:var(--bar);border-radius:0 4px 4px 0;min-width:2px}
.num{font-variant-numeric:tabular-nums;white-space:nowrap}
.scroll{overflow-x:auto;margin-top:16px;background:var(--surface);border:1px solid var(--line);border-radius:10px}
table{border-collapse:collapse;width:100%;min-width:680px}
th,td{text-align:left;padding:12px 16px;border-bottom:1px solid var(--line);vertical-align:top}
tr:last-child td{border-bottom:0}th{font-size:14px;color:var(--soft);font-weight:500}
td small{display:block;color:var(--soft);font-size:14px;max-width:42ch}
.r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
code{font:14px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}
ul{padding-left:20px;max-width:72ch}li{margin:6px 0}a{color:inherit}
@media(max-width:560px){.bars{grid-template-columns:1fr;gap:2px}.track{margin-bottom:12px}}
`;

export function page(a, { days, patterns = [], sampleData = false } = {}) {
  const work = a.rows.filter((r) => r.saves && r.hours > 0);
  const max = Math.max(...a.rows.map((r) => r.hours), 0.001);
  const none = a.hours === 0;
  const title = none ? 'Nothing tracked yet' : `AI could save you ${range(a.saves, roughly)} in ${plural(days, 'day')}`;
  const tile = (label, value, note) => `<div class="tile"><span>${label}</span><b>${value}</b><span>${note}</span></div>`;
  const perMonth = (pair, f) => (a.monthly ? `about ${range(pair.map((x) => x * a.monthly), f)} a month at this pace` : 'monthly figure needs 5 active days');

  const tiles = [
    tile('Time tracked', time(a.hours), `on ${plural(a.days, 'day')}`),
    tile('AI could save', range(a.saves, roughly), perMonth(a.saves, roughly)),
    tile('AI would cost', money(a.cost), a.monthly ? `about ${money(a.cost * a.monthly)} a month` : `at ${PRICE.model} prices`),
    a.worth ? tile('Worth to you, after AI cost', range(a.worth, money), `at ${money(a.rate)} an hour`)
      : tile('Worth to you', 'Set your rate', '<code>secondshift report --rate 40</code>'),
  ];

  const bars = a.rows.map((r) => `<div>${esc(r.label)}</div><div class="track"><div class="fill" style="width:${((r.hours / max) * 78).toFixed(1)}%" title="${esc(r.label)}: ${time(r.hours)}, mostly ${esc(r.places.join(', '))}"></div><span class="num">${time(r.hours)}</span></div>`).join('');

  const table = [...work].sort((x, y) => y.saves[1] - x.saves[1]).map((r) => `<tr><td><strong>${esc(r.label)}</strong><small>${esc(r.hand)}</small><small>Mostly ${esc(r.places.join(', '))}</small></td>
<td class="r">${time(r.hours)}</td><td class="r">${r.saves[1] ? range(r.saves, roughly) : 'None found'}</td><td class="r">${r.cost ? money(r.cost) : '\u2013'}</td>${a.worth ? `<td class="r">${r.saves[1] ? range(r.worth, money) : '\u2013'}</td>` : ''}</tr>`).join('');

  const hops = a.hops.length ? `<h2>Where you may be copying by hand</h2>
<p class="soft">You kept switching between these pairs within a few minutes. If you were moving information across, that is a good job for an automation.</p>
<ul>${a.hops.map((h) => `<li>${esc(h.places[0])} and ${esc(h.places[1])}: ${plural(h.trips, 'round trip')} on ${plural(h.days, 'day')}</li>`).join('')}</ul>` : '';

  const good = patterns.filter((p) => !p.problem);
  const scripts = good.length ? `<h2>Terminal routines ready to automate</h2>
<p class="soft">You repeat these by hand. The scripts are drafted, wait for your approval, and use no AI.</p>
<ul>${good.map((p) => `<li><strong>${esc(p.name)}</strong>, ${plural(p.runs, 'time')}: <code>${p.steps.map((s) => esc(readable(s))).join(' \u2192 ')}</code></li>`).join('')}</ul>` : '';

  const used = [...new Set(work.map((r) => r.basis))].filter((b) => BASIS[b]);
  const notes = [
    'Savings are estimates of what is possible, not a promise. The low end is careful and the high end is hopeful.',
    `AI cost is an estimate too: tokens for each hour of that work, at ${esc(PRICE.model)} prices of $${PRICE.input} in and $${PRICE.output} out per million (<a href="${PRICE.url}">22 December 2026</a>). A subscription is a flat price instead.`,
    ...used.map((b) => `${esc(work.filter((r) => r.basis === b).map((r) => r.label).join(', '))}: ${BASIS[b].url ? `<a href="${BASIS[b].url}">${esc(BASIS[b].text)}</a>` : esc(BASIS[b].text)}.`),
  ];
  if (a.guessedShare > 0.01) notes.push(`${Math.round(a.guessedShare * 100)}% of the time comes from browser and terminal history, which records when you opened something but not for how long. Other apps are missing from that part.`);

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head>
<body><main>
${sampleData ? '<p class="soft"><strong>Sample data.</strong> This is a made-up person, not you.</p>' : ''}
<h1>${esc(title)}</h1>
${none ? '<p>Start tracking with <code>secondshift start</code>, then come back tomorrow.</p>' : `<div class="tiles">${tiles.join('')}</div>
<h2>Where the time went</h2>
<div class="bars">${bars}</div>
<h2>What to hand to AI</h2>
<p class="soft">Biggest possible saving first.</p>
<div class="scroll"><table><thead><tr><th>Work</th><th class="r">Your time</th><th class="r">AI could save</th><th class="r">AI cost</th>${a.worth ? '<th class="r">Worth, after cost</th>' : ''}</tr></thead><tbody>${table}</tbody></table></div>
${hops}${scripts}
<h2>How this was worked out</h2>
<ul>${notes.map((n) => `<li>${n}</li>`).join('')}</ul>`}
</main></body></html>
`;
}
