// Sorts time into kinds of work, then estimates what AI could take over and what that is worth.

import { dayKey } from '../mine.js';

/**
 * saves: share of the time AI could save, [careful, hopeful].
 * tokens: thousands of tokens per hour of this work if AI helps with it, [read, written].
 * basis: a study where there is one. "estimate" means it is our own guess.
 */
export const KINDS = {
  email: { label: 'Email', saves: [0.07, 0.18], tokens: [150, 15], basis: 'copilot',
    hand: 'Summarise long threads and draft replies for you to check.' },
  writing: { label: 'Documents and notes', saves: [0.06, 0.4], tokens: [150, 25], basis: 'writing',
    hand: 'Write the first draft from your bullet points, then you edit.' },
  sheets: { label: 'Spreadsheets', saves: [0.1, 0.3], tokens: [250, 20], basis: 'estimate',
    hand: 'Clean data, write formulas and build the summary table.' },
  slides: { label: 'Slides and design', saves: [0.05, 0.2], tokens: [150, 25], basis: 'estimate',
    hand: 'Make the outline, the first layout and the image versions.' },
  research: { label: 'Searching and reading', saves: [0.1, 0.3], tokens: [400, 15], basis: 'estimate',
    hand: 'Read the pages for you and answer with links.' },
  coding: { label: 'Building software', saves: [0, 0.25], tokens: [800, 50], basis: 'coding',
    hand: 'Give it whole small tasks: tests, fixes and repetitive edits.' },
  chat: { label: 'Messages', saves: [0.05, 0.15], tokens: [100, 10], basis: 'estimate',
    hand: 'Catch up on long channels and draft longer answers.' },
  money: { label: 'Invoices and accounts', saves: [0.1, 0.3], tokens: [200, 15], basis: 'estimate',
    hand: 'Read bills and receipts, match them, and draft payment reminders.' },
  sales: { label: 'Sales and orders', saves: [0.1, 0.3], tokens: [200, 20], basis: 'estimate',
    hand: 'Prepare for calls, update the customer record and draft follow-ups.' },
  support: { label: 'Customer support', saves: [0.1, 0.3], tokens: [200, 20], basis: 'estimate',
    hand: 'Draft answers from your past replies and sort urgent cases first.' },
  hiring: { label: 'Hiring and people', saves: [0.05, 0.2], tokens: [200, 20], basis: 'estimate',
    hand: 'Write job posts, plan interviews and send updates to candidates.' },
  marketing: { label: 'Marketing', saves: [0.1, 0.3], tokens: [150, 30], basis: 'estimate',
    hand: 'Turn one idea into posts, emails and ad versions for you to pick from.' },
  admin: { label: 'Forms, tickets and admin', saves: [0.1, 0.3], tokens: [200, 15], basis: 'estimate',
    hand: 'Fill in forms, update records and sort tickets.' },
  meetings: { label: 'Meetings', saves: [0, 0], tokens: [0, 0], basis: 'meetings',
    hand: 'Notes and follow-ups help, but a large study found no time saved.' },
  ai: { label: 'Already using AI', saves: null },
  personal: { label: 'Personal', saves: null },
  other: { label: 'Not sorted', saves: null },
};

export const BASIS = {
  copilot: { text: 'Study of 6,000 workers: 7% to 18% less time reading email', url: 'https://arxiv.org/abs/2504.11443' },
  writing: { text: 'Low end: documents finished 6% faster in a study of 6,000 workers. High end: 40% less time on writing tasks in an MIT experiment',
    url: 'https://news.mit.edu/2023/study-finds-chatgpt-boosts-worker-productivity-writing-0714' },
  coding: { text: 'Our estimate. Results vary a lot: one trial found experienced developers 19% slower with AI', url: 'https://arxiv.org/abs/2507.09089' },
  meetings: { text: 'Study of 6,000 workers: no significant change', url: 'https://arxiv.org/abs/2504.11443' },
  estimate: { text: 'Our estimate, not a study' },
};

// US dollars per million tokens, read from the pricing page on 22 December 2026.
export const PRICE = { model: 'Claude Sonnet 5.6', input: 2, output: 10, url: 'https://platform.claude.com/docs/en/about-claude/pricing' };

// First match wins, so the narrow rules come before the broad ones.
const SITES = [
  ['ai', /(^|\.)(claude\.ai|chatgpt\.com|openai\.com|gemini\.google\.com|perplexity\.ai|copilot\.microsoft\.com|v0\.dev|lovable\.dev|midjourney\.com)$/],
  ['email', /^(mail\.google\.com|outlook\.(live|office|office365)\.com|mail\.yahoo\.com|mail\.proton\.me|app\.fastmail\.com)$/],
  ['meetings', /^(meet\.google\.com|teams\.live\.com)$|(^|\.)zoom\.(us|com)$/],
  ['sheets', /^(sheets\.google\.com|airtable\.com)$/],
  ['slides', /(^|\.)(figma\.com|canva\.com|miro\.com|slides\.google\.com|pitch\.com|framer\.com)$/],
  ['writing', /^(docs\.google\.com|notion\.so|.*\.notion\.site|app\.notion\.com|coda\.io|medium\.com|substack\.com)$/],
  ['chat', /^(app\.slack\.com|web\.whatsapp\.com|web\.telegram\.org|discord\.com|messenger\.com|teams\.microsoft\.com)$/],
  ['coding', /(^|\.)(github\.com|gitlab\.com|bitbucket\.org|stackoverflow\.com|npmjs\.com|vercel\.com|netlify\.app|console\.aws\.amazon\.com|portal\.azure\.com|console\.cloud\.google\.com|supabase\.com|developer\.mozilla\.org)$|^localhost$|^127\.0\.0\.1$/],
  ['money', /(^|\.)(quickbooks\.intuit\.com|qbo\.intuit\.com|xero\.com|stripe\.com|freshbooks\.com|waveapps\.com|sage\.com|bill\.com|expensify\.com|books\.zoho\.com|invoice\.zoho\.com|gusto\.com|ramp\.com|brex\.com)$/],
  ['sales', /(^|\.)(hubspot\.com|salesforce\.com|force\.com|pipedrive\.com|crm\.zoho\.com|close\.com|apollo\.io|calendly\.com|docusign\.(net|com)|admin\.shopify\.com|myshopify\.com|sellercentral\.amazon\.\w+|squareup\.com)$/],
  ['support', /(^|\.)(zendesk\.com|intercom\.com|freshdesk\.com|helpscout\.net|gorgias\.com|front\.com|desk\.zoho\.com)$/],
  ['hiring', /(^|\.)(greenhouse\.io|lever\.co|workable\.com|ashbyhq\.com|bamboohr\.com|indeed\.com|bayt\.com|recruitee\.com|deel\.com|rippling\.com)$/],
  ['marketing', /(^|\.)(ads\.google\.com|analytics\.google\.com|business\.facebook\.com|adsmanager\.facebook\.com|mailchimp\.com|klaviyo\.com|buffer\.com|hootsuite\.com|semrush\.com|ahrefs\.com|wix\.com|squarespace\.com|webflow\.com|ads\.tiktok\.com)$/],
  ['admin', /(^|\.)(linear\.app|atlassian\.net|asana\.com|trello\.com|monday\.com|clickup\.com|calendar\.google\.com|forms\.google\.com)$/],
  ['personal', /(^|\.)(youtube\.com|netflix\.com|facebook\.com|instagram\.com|tiktok\.com|x\.com|twitter\.com|reddit\.com|twitch\.tv|spotify\.com|amazon\.\w+|ebay\.com|disneyplus\.com|shahid\.mbc\.net|booking\.com|airbnb\.com)$/],
];
const APPS = [
  ['ai', /^(claude|chatgpt|perplexity)$/i],
  ['email', /^(mail|microsoft outlook|outlook|spark|superhuman|airmail)/i],
  ['meetings', /^(zoom|microsoft teams|facetime|webex)/i],
  ['sheets', /^(microsoft excel|numbers)$/i],
  ['slides', /^(microsoft powerpoint|keynote|figma|sketch|adobe (?!acrobat)|canva|affinity)/i],
  ['writing', /^(microsoft word|pages|notes|notion|obsidian|bear|textedit|craft|ulysses|onenote|notepad|wordpad)$/i],
  ['chat', /^(slack|messages|whatsapp|telegram|discord|signal)/i],
  ['coding', /^(terminal|windows terminal|powershell|command prompt|git bash|iterm2?|warp|ghostty|kitty|alacritty|wezterm|code|visual studio|cursor|windsurf|zed|xcode|intellij|pycharm|webstorm|goland|android studio|sublime text|docker|postman|tableplus|github desktop|sourcetree)/i],
  ['money', /^(quickbooks|xero|sage|freshbooks|tally)/i],
  ['admin', /^(calendar|reminders|linear|asana|todoist|things)/i],
  ['research', /^(preview|adobe acrobat|books|dictionary)/i],
  ['personal', /^(music|spotify|tv|photos|podcasts|steam|app store|games?)$/i],
];

export function kindOf({ app, host, title, kind: known }) {
  // Sorted when it was recorded, because the title that decided it is not kept.
  if (known && KINDS[known]) return known;
  if (host) {
    if (host === 'docs.google.com' && /google sheets/i.test(title ?? '')) return 'sheets';
    if (host === 'docs.google.com' && /google slides/i.test(title ?? '')) return 'slides';
    if (host === 'docs.google.com' && /google forms/i.test(title ?? '')) return 'admin';
    return SITES.find(([, r]) => r.test(host))?.[0] ?? 'research';
  }
  const kind = APPS.find(([, r]) => r.test(app))?.[0];
  // That includes a browser with no site: a private window, a private site or an empty tab.
  if (kind) return kind;

  return 'other';
}

export const placeOf = (s) => s.host ?? s.app;

/** Pairs of places someone keeps hopping between, which often means copying by hand. */
export function hops(spans) {
  const pairs = new Map();
  const places = [];
  for (const s of spans) {
    const kind = kindOf(s);
    if (['personal', 'other', 'meetings'].includes(kind)) { places.push(null); continue; }
    const before = places.at(-1);
    if (before?.place === placeOf(s) && s.ts - before.ts <= 600_000) continue;
    places.push({ place: placeOf(s), ts: s.ts });
  }
  // A, B, A within ten minutes is one round trip. Moving on two at a time avoids counting it twice.
  for (let i = 0; i + 2 < places.length; i++) {
    const [a, b, c] = places.slice(i, i + 3);
    if (!a || !b || !c || a.place !== c.place || c.ts - a.ts > 600_000) continue;
    const key = [a.place, b.place].sort().join('\n');
    const p = pairs.get(key) ?? { places: key.split('\n'), trips: 0, days: new Set() };
    p.trips += 1;
    p.days.add(dayKey(a.ts));
    pairs.set(key, p);
    i++;
  }
  return [...pairs.values()].filter((p) => p.trips >= 5 && p.days.size >= 2)
    .map((p) => ({ ...p, days: p.days.size })).sort((a, b) => b.trips - a.trips).slice(0, 5);
}

const WORKDAYS = 22;

export function advise(spans, { rate = null, kinds = {} } = {}) {
  const totals = new Map();
  const days = new Set();
  let secs = 0;
  let guessed = 0;
  for (const s of spans) {
    const kind = kindOf(s);
    const t = totals.get(kind) ?? { secs: 0, places: new Map() };
    t.secs += s.secs;
    t.places.set(placeOf(s), (t.places.get(placeOf(s)) ?? 0) + s.secs);
    totals.set(kind, t);
    secs += s.secs;
    if (s.guessed) guessed += s.secs;
    days.add(dayKey(s.ts));
  }
  const rows = [...totals].map(([id, t]) => {
    const kind = { ...KINDS[id], ...kinds[id] };
    const hours = t.secs / 3600;
    const row = {
      id, label: kind.label, hand: kind.hand, basis: kinds[id]?.saves ? 'yours' : kind.basis, hours,
      places: [...t.places].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p]) => p),
      counted: Boolean(kind.saves), saves: null, cost: 0, worth: null,
    };
    if (!kind.saves) return row;
    row.saves = kind.saves.map((x) => x * hours);
    // AI that saves nothing is not worth paying for, so it is not in the cost either.
    if (kind.saves[1] > 0) row.cost = hours * (kind.tokens[0] * PRICE.input + kind.tokens[1] * PRICE.output) / 1000;
    if (rate) row.worth = row.saves.map((h) => h * rate - row.cost);
    return row;
  }).sort((a, b) => b.hours - a.hours);

  const sum = (f) => rows.reduce((n, r) => n + f(r), 0);
  const saves = [0, 1].map((i) => sum((r) => r.saves?.[i] ?? 0));
  const cost = sum((r) => r.cost);
  return {
    rows, hours: secs / 3600, days: days.size, guessedShare: secs ? guessed / secs : 0, saves, cost, rate,
    worth: rate ? saves.map((h) => h * rate - cost) : null,
    // Fewer than five days says too little about a month.
    monthly: days.size >= 5 ? WORKDAYS / days.size : null,
    hops: hops([...spans].sort((a, b) => a.ts - b.ts)),
  };
}
