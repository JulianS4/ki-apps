// Life OS shell: routing, navigation, shared context, delegated events, offline cache.
import { createStore, pickBackend } from './core/store.js';
import { applyAccent } from './core/theme.js';
import { track } from './core/sync.js';
import { createCloud } from './core/cloud.js';
import { seedPlans } from './core/seed.js';
import { langOf, startTranslation } from './core/i18n.js';
import { applyInbox } from './areas/cockpit/inbox.js';
import { parseRoute } from './core/routes.js';
import { runMigrations } from './core/migrate.js';
import * as settings from './areas/settings.js';
import * as training from './areas/training/index.js';
import * as recovery from './areas/recovery/index.js';
import * as food from './areas/food/index.js';
import * as routines from './areas/routines/index.js';
import * as body from './areas/body/index.js';
import * as arena from './areas/arena/index.js';
import { arenaOnly } from './areas/arena/index.js';
import * as cockpit from './areas/cockpit/home.js';
import * as finance from './areas/cockpit/finance.js';
import * as school from './areas/cockpit/school.js';
import * as projects from './areas/cockpit/projects.js';
import * as agents from './areas/cockpit/agents.js';
import * as notes from './areas/cockpit/notes.js';
import * as integrations from './areas/cockpit/integrations.js';
import * as importPage from './areas/cockpit/imports.js';
import * as calendar from './areas/cockpit/calendar.js';
import * as goals from './areas/cockpit/goals.js';
import * as score from './areas/score/index.js';
import * as focus from './areas/focus/index.js';
import { FAMILY } from './areas/cockpit/ui.js';
import { navKey, sideNav, bottomNav, moreList } from './areas/cockpit/nav.js';
import { beep } from './core/guided.js';

const $ = s => document.querySelector(s);

// localStorage can be missing or throw (private mode, blocked cookies); then
// the app runs on memory and says so, because nothing survives a restart.
const { backend, persistent } = pickBackend(() => window.localStorage);

const AREAS = { training, recovery, food, routines, body, arena, settings, cockpit, finance, school, projects, agents, notes, integrations, import: importPage, calendar, goals, score, focus };
const TITLES = { training: 'Training', recovery: 'Recovery', food: 'Ernährung', routines: 'Routinen', body: 'Gesundheit', arena: 'Arena' };
let toastT = null, current = null, needs = false, rzT = null, syncT = null;
const raw = createStore(backend);
const pos = {};

const ctx = {
  // every change to area data is noted and synced a few seconds later (when a server is set up)
  store: track(raw, () => Date.now(), () => { clearTimeout(syncT); syncT = setTimeout(() => ctx.cloud.syncNow(), 4000); }),
  now: () => new Date(),
  prevHash: null,
  rerender: () => render(),
  setStatus: t => { $('#status').textContent = t; },
  toast(title, line) {
    const t = $('#toast'), b = document.createElement('b');
    b.textContent = title;
    t.replaceChildren(b, document.createTextNode(line));
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), 3800);
  },
  go: h => { location.hash = h; },
  reloadAll: () => Object.values(AREAS).forEach(a => a.reload && a.reload(ctx)),
};

// The top bar: the app name on phones, or the name of a body/health area;
// an area may add its own tabs on the right.
function header(route, area) {
  const solo = arenaOnly(ctx.store);
  const left = route.area === 'arena' && solo ? '<span class="brand">Arena</span>'
    : route.area === 'settings' && solo ? '<a class="home" href="#arena" aria-label="Zurück zur Arena">‹</a><span class="brand">Einstellungen</span>'
    : TITLES[route.area] ? `<span class="brand">${TITLES[route.area]}</span>`
      : '<a class="brand m" href="#uebersicht">Life OS</a>';
  const right = area.header ? area.header(route, ctx) : '';
  // a running focus timer shows on every other page
  const chip = route.area === 'focus' ? '' : focus.focusChip(ctx);
  return `<div class="lead">${left}${chip}</div>${right}`;
}

function render() {
  const ae = document.activeElement;
  if (ae && /INPUT|TEXTAREA/.test(ae.tagName) && ae.closest('#main')) { needs = true; return; }
  needs = false;
  const route = parseRoute(location.hash), area = AREAS[route.area];
  // Uygar sees only the arena (and settings) until he shows everything.
  if (arenaOnly(ctx.store) && route.area !== 'arena' && route.area !== 'settings') { location.replace('#arena'); return; }
  focus.catchUp(ctx);
  current = { route, area };
  const key = navKey(route);
  document.body.classList.toggle('wide', FAMILY.includes(route.area) || route.area === 'settings');
  document.body.classList.toggle('solo', arenaOnly(ctx.store));
  $('#side').innerHTML = sideNav(key);
  $('#bnav').innerHTML = bottomNav(key);
  $('#top').innerHTML = header(route, area);
  $('#main').innerHTML = area.render(route, ctx);
  if (area.mount) area.mount($('#main'), route, ctx);
  const h1 = $('#main h1');
  document.title = h1 && h1.textContent.trim() ? `${h1.textContent.trim()} · Life OS` : 'Life OS';
}

for (const type of ['click', 'input', 'change']) {
  const name = 'on' + type[0].toUpperCase() + type.slice(1);
  $('#main').addEventListener(type, e => { if (current && current.area[name]) current.area[name](e, current.route, ctx); });
}
$('#main').addEventListener('focusout', () => setTimeout(() => { if (needs) render(); }, 0));

// "Mehr" on the phone: every area in a dialog (Escape and the backdrop close it).
const more = $('#more');
document.addEventListener('click', e => {
  if (e.target.closest && e.target.closest('[data-skip]')) { $('#main').focus(); return; }
  const t = e.target.closest && e.target.closest('[data-nav]');
  if (t && t.dataset.nav === 'more') {
    more.innerHTML = moreList(navKey(parseRoute(location.hash)));
    more.showModal();
    t.setAttribute('aria-expanded', 'true');
  } else if ((t && t.dataset.nav === 'close') || e.target === more || (e.target.closest && e.target.closest('#more a'))) more.close();
});
more.addEventListener('close', () => { const b = $('#bnav [data-nav="more"]'); if (b) b.setAttribute('aria-expanded', 'false'); });

addEventListener('hashchange', e => {
  const o = new URL(e.oldURL).hash, n = location.hash;
  pos[o] = scrollY;
  ctx.prevHash = o;
  const next = parseRoute(n), area = AREAS[next.area], left = AREAS[parseRoute(o).area];
  // The area being left hears about it too, so it can stop a running timer.
  // (an address from an older version may name no area at all)
  if (left && left !== area && left.onNavigate) left.onNavigate(next, ctx);
  if (area.onNavigate) area.onNavigate(next, ctx);
  const fromNav = document.activeElement && document.activeElement.closest && document.activeElement.closest('#side, #bnav, #more');
  render();
  // Keyboard and screen-reader users land in the new page, not on <body>.
  if (fromNav || document.activeElement === document.body) $('#main').focus({ preventScroll: true });
  // Coming back from an exercise's progress page keeps your place.
  scrollTo(0, parseRoute(o).view === 'ex' && next.view !== 'ex' && pos[n] != null ? pos[n] : 0);
});
addEventListener('resize', () => {
  if (current && current.area.redrawOnResize && current.area.redrawOnResize(current.route)) {
    clearTimeout(rzT);
    rzT = setTimeout(render, 150);
  }
});

// Home-screen apps resume without reloading: redraw so "Heute" and the
// training day follow the clock instead of showing this morning's state.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); ctx.cloud.syncNow(); } });
addEventListener('pagehide', () => ctx.cloud.syncNow());
setInterval(() => { if (!document.hidden) ctx.cloud.syncNow(); }, 60000);
setInterval(() => { if (!document.hidden && current && (current.route.area === 'cockpit' || current.route.area === 'calendar')) render(); }, 60000);
// A focus phase that ends while another page is open is saved (and heard) there too.
setInterval(() => { if (!document.hidden && current && current.route.area !== 'focus' && focus.catchUp(ctx)) { beep(); render(); } }, 15000);

// The server (if set up): settings redraw on each step; pulled changes reload the areas.
ctx.cloud = createCloud({ raw, onChange: () => { if (current && current.route.area === 'settings') render(); }, reloadAll: () => { ctx.reloadAll(); render(); }, afterSync: () => {
  // start plans for the server, then what the server fetched from Notion by itself
  const seeded = seedPlans(ctx.store).length;
  applyInbox(ctx).then(r => { if (r || seeded) { ctx.reloadAll(); render(); } }, e => console.warn('Notion-Abgleich:', e));
} });
runMigrations(ctx.store);
applyAccent(ctx.store);
if (training.init) training.init(ctx);
if (recovery.init) recovery.init(ctx);
render();
// Back from the Google sign-in for Fitbit: say how it went, then drop the hint from the address.
{
  const g = new URLSearchParams(location.search).get('google');
  const GOOGLE_SAYS = {
    ok: ['Fitbit verbunden ✓', 'Die Daten kommen mit dem nächsten Abgleich des Servers (bis zu 15 Minuten).'],
    'nicht-verknuepft': ['Noch nicht verknüpft', 'Dein Google-Konto ist noch nicht mit Google Health verknüpft – in der Fitbit-/Google-Health-App anmelden und erneut verbinden.'],
    abgelehnt: ['Abgebrochen', 'Die Verbindung mit Google wurde nicht erlaubt.'],
  };
  if (g) {
    const [t, x] = GOOGLE_SAYS[g] || ['Verbinden hat nicht geklappt', 'Bitte in den Einstellungen nochmal „Mit Google verbinden“.'];
    setTimeout(() => ctx.toast(t, x), 300);
    history.replaceState(null, '', location.pathname + location.hash);
  }
}
if (langOf(raw) === 'en') startTranslation(document);
ctx.cloud.boot();
if (!persistent) ctx.setStatus('Speichern nicht möglich – privater Modus? Einträge gehen beim Schließen verloren.');
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
