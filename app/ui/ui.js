const api = window.secondshift;
const $ = (id) => document.getElementById(id);

const length = (secs) => {
  const m = Math.round(secs / 60);
  if (m < 1) return 'under 1 min';
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
const day = (ms) => new Date(ms).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const texts = {
  tracking: (v) => [`Tracking, day ${v.day} of ${v.days}`, `Your full report comes on ${day(v.ends)}. You can open an early one at any time.`],
  paused: (v) => ['Paused', v.pausedUntil ? `Nothing is recorded. It starts again at ${clock(v.pausedUntil)}, ${day(v.pausedUntil)}.` : 'Nothing is recorded until you resume.'],
  finished: (v) => ['Your report is ready', `It covers your ${v.days} days, until ${day(v.ends)}. Nothing is recorded now.`],
  stopped: () => ['Not tracking', 'Nothing is recorded. What you recorded before is still on this computer.'],
};

let filled = false;

function drawHome(v) {
  const [status, detail] = texts[v.phase](v);
  $('status').textContent = status;
  $('detail').textContent = detail;
  const idle = v.phase === 'stopped' || v.phase === 'finished';
  $('days').hidden = idle;
  $('days').replaceChildren(...Array.from({ length: v.days ?? 0 }, (_, i) => {
    const box = document.createElement('i');
    box.className = i < v.day ? 'on' : '';
    return box;
  }));
  $('again').hidden = !idle;
  $('again-button').classList.toggle('primary', v.phase === 'stopped');
  $('report').classList.toggle('primary', v.phase !== 'stopped');
  $('resume').hidden = v.phase !== 'paused';
  $('pause').hidden = v.phase !== 'tracking';
  $('stop').hidden = idle;

  $('problem').hidden = !(v.error || v.websitesBlocked);
  $('problem-button').hidden = Boolean(v.error) || v.platform !== 'darwin';
  $('problem-text').textContent = v.error
    ? `Tracking is not working right now, and secondshift keeps trying. Reason: ${v.error}`
    : 'secondshift cannot see which website is open. In System Settings, under Privacy & Security, Automation, turn on your browser under secondshift. If it is already on, turn it off and on again. This can happen after an update.';

  const { secs, top, more } = v.today;
  $('today-total').textContent = secs ? `${length(secs)} in total${more ? `, with ${more} more not listed` : ''}` : idle ? 'Nothing.' : 'Nothing yet. The first entries take a few minutes to show up.';
  $('today').replaceChildren(...top.map((x) => {
    const row = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = name.title = x.name;
    const bar = document.createElement('meter');
    bar.max = top[0].secs;
    bar.value = x.secs;
    bar.setAttribute('aria-hidden', 'true');
    const time = document.createElement('b');
    time.textContent = length(x.secs);
    row.append(name, bar, time);
    return row;
  }));

  // Filled once, so a refresh cannot wipe what someone is typing.
  if (!filled) {
    filled = true;
    const f = $('settings').elements;
    f.rate.value = v.rate ?? '';
    f.exclude.value = v.exclude.join('\n');
    f.openAtLogin.checked = v.openAtLogin;
  }
  $('version').textContent = `secondshift ${v.version}`;
}

async function draw() {
  const v = await api.view();
  if (!v) return;
  $('setup').hidden = v.phase !== 'setup';
  $('home').hidden = v.phase === 'setup';
  for (const e of document.querySelectorAll('.mac')) e.hidden = v.platform !== 'darwin';
  if (v.phase !== 'setup') drawHome(v);
}

async function act(name, value, button) {
  $('message').hidden = true;
  if (button) button.disabled = true;
  const { error } = await api.act(name, value);
  if (button) button.disabled = false;
  if (error) {
    $('message').textContent = error;
    $('message').hidden = false;
    $('message').scrollIntoView({ block: 'nearest' });
  }
  await draw();
  return !error;
}

for (const b of document.querySelectorAll('[data-act]')) b.addEventListener('click', () => act(b.dataset.act, undefined, b));

$('begin').addEventListener('submit', (event) => {
  event.preventDefault();
  const f = event.target.elements;
  act('begin', { agreed: f.agreed.checked, days: Number(f.days.value), openAtLogin: f.openAtLogin.checked, rate: f.rate.value === '' ? null : Number(f.rate.value) }, event.submitter);
});

$('again').addEventListener('submit', (event) => {
  event.preventDefault();
  act('start', Number(event.target.elements.days.value), event.submitter);
});

$('pause').querySelector('select').addEventListener('change', (event) => {
  const { value } = event.target;
  event.target.value = '';
  if (value) act('pause', value);
});

$('settings').addEventListener('submit', async (event) => {
  event.preventDefault();
  const f = event.target.elements;
  $('saved').textContent = '';
  const ok = await act('settings', {
    rate: f.rate.value === '' ? null : Number(f.rate.value),
    exclude: f.exclude.value.split('\n'),
    openAtLogin: f.openAtLogin.checked,
  }, event.submitter);
  if (ok) $('saved').textContent = 'Saved';
});

api.onChange(draw);
setInterval(() => { if (!document.hidden) draw(); }, 10_000);
draw();
