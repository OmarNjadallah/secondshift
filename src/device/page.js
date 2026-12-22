// The report as one self-contained page. It names apps and sites, never window titles.

import { readable } from '../build.js';
import { BASIS, PRICE } from './advise.js';
import { BENCHMARKS, REDESIGN_FACT } from './blueprints.js';
import { flowMap, todayMap } from './draw.js';
import { chainText, stepName } from './steps.js';
import { routeFacts, routeText } from '../trace.js';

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
:root{color-scheme:light;--page:#f4f6f9;--surface:#fff;--ink:#191919;--soft:#5c6470;--line:#dfe3e9;--bar:#257de0;--ai:#1b64be;--lane:#eef2f8}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--page:#101215;--surface:#191919;--ink:#efefef;--soft:#a3a8b0;--line:#30343a;--bar:#338ced;--ai:#1757ac;--lane:#1f242b}}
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
blockquote{margin:0 0 16px;padding:14px 18px;background:var(--surface);border:1px solid var(--line);border-radius:10px;max-width:72ch}
ul,ol{padding-left:20px;max-width:72ch}li{margin:6px 0}a{color:inherit}
.process{border-top:1px solid var(--line);margin-top:36px;padding-top:28px}
h3{font-size:19px;margin:0 0 4px}h4{font-size:16px;margin:24px 0 6px}
.draw{overflow-x:auto;padding:4px 0}
svg{display:block}svg text{font-size:14px;fill:var(--ink)}svg .strong{font-weight:600}svg .quiet,svg .count{fill:var(--soft)}
svg .box,svg .ask{fill:var(--surface);stroke:var(--soft)}svg .outside{stroke-dasharray:4 3}svg .box.ai{fill:var(--ai);stroke:none}svg .onai{fill:#fff}
svg .ask{stroke:var(--ink);stroke-width:2}svg .lane{fill:var(--lane)}svg .lane.odd{fill:none}svg .move,svg .flow{fill:none;stroke:var(--soft)}
svg .flow{stroke-width:1.5}svg .tip{fill:var(--soft)}svg .gapfill{fill:var(--page)}
.scroll+p{margin-top:16px}.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:4px 32px;margin-top:12px}
@media print{body{background:#fff}.process{break-inside:avoid}}
@media(max-width:560px){.bars{grid-template-columns:1fr;gap:2px}.track{margin-bottom:12px}}
`;

const pct = (x) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0).replace(/\.0$/, '')}%`;
function minutes(exact) {
  const secs = Math.round(exact);
  if (secs >= 3600) return time(secs / 3600);
  return `${Math.floor(secs / 60)}m${secs % 60 ? ` ${secs % 60}s` : ''}`;
}
const WHO = { remove: 'Gone', ai: 'AI does it', you: 'You decide' };

function scorecard(k) {
  const live = 'Needs live tracking';
  const bench = (b) => `<strong>${b.value}</strong><small>${esc(b.text)} (<a href="${b.url}">${esc(b.source)}</a>)</small>`;
  const none = '<small>No comparable public figure found</small>';
  const row = (name, note, now, b, target, how) => `<tr><td><strong>${name}</strong><small>${note}</small></td><td>${now}</td><td>${b}</td><td><strong>${target}</strong><small>${how}</small></td></tr>`;
  const replay = 'Replay of your own days, with quick looks at email and chat handled in batches';
  return `<h2>Scorecard</h2>
<p class="soft">The numbers to watch, against current benchmarks. Benchmarks are measured in slightly different ways, so read them as a guide.</p>
<div class="scroll"><table><thead><tr><th>KPI</th><th>You today</th><th>Benchmark</th><th>90-day target</th></tr></thead><tbody>
${row('Unbroken work', 'Average time on one kind of work', k.rhythmKnown ? minutes(k.focus.now) : live, bench(BENCHMARKS.focus), k.rhythmKnown ? minutes(k.focus.target) : '\u2013', k.rhythmKnown ? replay : '')}
${row('Switching', 'Changes of app or site in a working hour', k.rhythmKnown ? k.switches.now.toFixed(1) : live, none, k.rhythmKnown ? k.switches.target.toFixed(1) : '\u2013', k.rhythmKnown ? replay : '')}
${row('Meetings and messages', 'Per working day, without email', minutes(k.together.now), bench(BENCHMARKS.together), range(k.together.target.map((s) => s / 3600), time), 'From the redesigns below')}
${row('Time in AI tools', 'Share of working time', pct(k.aiShare.now), bench(BENCHMARKS.aiShare), k.aiShare.now >= 0.07 ? 'Hold' : '7% to 10%', k.aiShare.now >= 0.07 ? 'More is not always better' : 'The benchmark range')}
${row('Time given back', 'Share of working time AI saves', '<small>Not measured yet. Compare your next report with this one</small>', bench(BENCHMARKS.saved), range(k.saved.target, pct), 'Careful use of AI now, or one successful redesign')}
</tbody></table></div>`;
}

function redesign(p, i, a) {
  const loop = p.map.links[0];
  return `<section class="process"><h3>${i + 1}. ${esc(p.name)}: ${time(p.hours)} today, ${range(p.saves.map((s) => p.hours - s).reverse(), roughly)} as the target</h3>
<p class="soft"><strong>The usual problem:</strong> ${esc(p.old)}${loop && loop.count >= 5 ? ` The busiest path is ${esc(loop.between[0])} and ${esc(loop.between[1])}, with ${loop.count} moves between them.` : ''}</p>
<h4>Today, as tracked</h4>${todayMap(p.map, `t${i}`, time)}
<h4>From a blank page</h4><p><strong>The outcome:</strong> ${esc(p.outcome)}</p>
<div class="scroll"><table><thead><tr><th>If this were built today, would the step exist?</th><th>Answer</th><th>Why</th></tr></thead><tbody>${p.steps.map(([s, who, why]) => `<tr><td>${esc(s)}</td><td><strong>${WHO[who]}</strong></td><td>${esc(why)}</td></tr>`).join('')}</tbody></table></div>
<h4>AI-native design</h4>${flowMap(p.flow, `f${i}`)}
<h4>How to automate it</h4><ol>${p.automate.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
<p class="soft">Words to give an AI assistant:</p><blockquote>${esc(p.prompt)}</blockquote>
<div class="pair"><p><strong>Safety rule:</strong> ${esc(p.guard)}</p><p><strong>Start with:</strong> ${esc(p.first)}</p></div></section>`;
}

function twoWays(a, k) {
  const cell = (pair, f) => range(pair, f);
  const r = k.redesign;
  const worth = a.rate ? r.saves.map((h) => h * a.rate - r.cost) : null;
  const row = (name, note, saves, cost, w) => `<tr><td><strong>${name}</strong><small>${note}</small></td><td class="r">${cell(saves, roughly)}</td><td class="r">${money(cost)}</td>${w ? `<td class="r">${cell(w, money)}</td>` : ''}</tr>`;
  return `<div class="scroll"><table><thead><tr><th>Two ways to use AI</th><th class="r">Time saved</th><th class="r">AI cost</th>${worth ? '<th class="r">Worth, after cost</th>' : ''}</tr></thead><tbody>
${row('Add AI to how you work now', 'Based on studies where they exist, and our estimates elsewhere', a.saves, a.cost, a.worth)}
${row('Redesign the process', 'Design targets, to be proven in a pilot', r.saves, r.cost, worth)}</tbody></table></div>`;
}

function plan(list) {
  const [one, ...rest] = list;
  const names = (xs) => xs.map((p) => `\u201c${esc(p.name)}\u201d`).join(' and ');
  return `<h2>90-day plan</h2><ul>
<li><strong>Days 1 to 30, prove it:</strong> start ${names([one])}, the biggest target. ${esc(one.first)}</li>
<li><strong>Days 31 to 60, redesign it:</strong> if the pilot saves time without new mistakes, move to the new design${rest.length ? `, and pilot ${names(rest.slice(0, 1))}` : ''}. If not, stop and keep the old way.</li>
<li><strong>Days 61 to 90, spread it:</strong> ${rest.length > 1 ? `add ${names(rest.slice(1))}. ` : ''}Run this report again and compare the scorecard.</li></ul>`;
}

function byHand(hand, traced) {
  const seen = hand.length ? `<h2>Steps you repeat by hand</h2>
<p class="soft">The same steps in the same order, in any app. Steps come from common words in the address, such as \u201cnew invoice\u201d. What you read, typed or copied is not recorded.</p>
<ul>${hand.map((h) => `<li><strong>${esc(chainText(h))}</strong>: ${plural(h.runs, 'time')} on ${plural(h.days, 'day')}, about ${minutes(h.secs)} each.${h.copied ? ` In ${h.copied} of them you copied something${h.copiedAt === null ? '' : `, mostly in ${esc(stepName(h.steps[h.copiedAt]))}`}.` : ''}</li>`).join('')}</ul>
<p>To automate one, ask your AI agent: \u201cUse secondshift to take over the steps I repeat by hand.\u201d</p>` : '';
  const has = traced && (traced.routes.length || traced.repeats.length);
  const apps = has ? `<h2>Work you carry between apps</h2>
<p class="soft">From ${plural(traced.items, 'item')} in the apps you connected (${esc(traced.apps.join(', '))}), checked on ${new Date(traced.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}. Only these counts were kept.</p>
<ul>${traced.routes.map((r) => `<li><strong>${esc(routeText(r))}</strong>. ${esc(routeFacts(r))}</li>`).join('')}${traced.repeats.map((r) => `<li><strong>Nearly the same ${esc(r.kind)} in ${esc(r.app)}</strong>, written ${plural(r.runs, 'time')}</li>`).join('')}</ul>` : '';
  return seen + apps;
}

export function page(a, { days, patterns = [], sampleData = false, redesigns = [], kpi = null, files = null, hand = [], traced = null } = {}) {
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

  // The steps say the same with more detail, when there are any.
  const hops = a.hops.length && !hand.length ? `<h2>Where you may be copying by hand</h2>
<p class="soft">You kept switching between these pairs within a few minutes. If you were moving information across, that is a good job for an automation.</p>
<ul>${a.hops.map((h) => `<li>${esc(h.places[0])} and ${esc(h.places[1])}: ${plural(h.trips, 'round trip')} on ${plural(h.days, 'day')}</li>`).join('')}</ul>` : '';

  const good = patterns.filter((p) => !p.problem);
  const scripts = good.length ? `<h2>Terminal routines ready to automate</h2>
<p class="soft">You repeat these by hand. The scripts are drafted, wait for your approval, and use no AI.</p>
<ul>${good.map((p) => `<li><strong>${esc(p.name)}</strong>, ${plural(p.runs, 'time')}: <code>${p.steps.map((s) => esc(readable(s))).join(' \u2192 ')}</code></li>`).join('')}</ul>` : '';

  const used = [...new Set(work.map((r) => r.basis))].filter((b) => BASIS[b]);
  const notes = [
    'Savings are estimates of what is possible, not a promise. The low end is careful and the high end is hopeful.',
    ...(redesigns.length ? ['The \u201ctoday\u201d drawings show the apps and sites you were in and your moves between them. They cannot show what you did there, so correct them before you act.',
      'The new designs start from standard blueprints for each kind of work, chosen by where your time goes. Their targets are ours, not from a study, and assume AI use costs twice as much.'] : []),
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
${kpi ? scorecard(kpi) : ''}
${byHand(hand, traced)}
<h2>Where the time went</h2>
<div class="bars">${bars}</div>
${files?.length ? `<h2>What came in and what went out</h2>
<p class="soft">Files on this computer. Only the counts are used, never names or contents. A file you changed several times counts once.</p>
<div class="scroll"><table><thead><tr><th>Type</th><th class="r">Received or downloaded</th><th class="r">Made or changed</th></tr></thead><tbody>${files.map((f) => `<tr><td>${esc(f.type)}</td><td class="r">${f.received}</td><td class="r">${f.made}</td></tr>`).join('')}</tbody></table></div>` : ''}
${redesigns.length ? `<h2>Rethink the work, not just the tools</h2>
<p>${esc(REDESIGN_FACT.text)} (<a href="${REDESIGN_FACT.url}">${esc(REDESIGN_FACT.source)}</a>)</p>
${twoWays(a, kpi)}
<p>Reaching every redesign target would give back ${range(kpi.redesign.share, pct)} of your working time. US workers report 2.2% today, so treat that as a ceiling to aim at and prove one process first.</p>
${redesigns.map((p, i) => redesign(p, i, a)).join('')}
${plan(redesigns)}` : ''}
<h2>What to hand to AI right away</h2>
<p class="soft">Without changing how you work. Biggest possible saving first.</p>
<div class="scroll"><table><thead><tr><th>Work</th><th class="r">Your time</th><th class="r">AI could save</th><th class="r">AI cost</th>${a.worth ? '<th class="r">Worth, after cost</th>' : ''}</tr></thead><tbody>${table}</tbody></table></div>
${hops}${scripts}
<h2>How this was worked out</h2>
<ul>${notes.map((n) => `<li>${n}</li>`).join('')}</ul>`}
</main></body></html>
`;
}
