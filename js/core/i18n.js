// Language: German is how the app is written; English is laid over it. When English is on,
// every text node and label the app shows is looked up in the dictionary (js/core/lang-en.js)
// right after it appears – numbers are carried over, lines made of "a · b · c" are translated
// part by part, and a few patterns cover recurring sentences. What is not in the dictionary –
// the person's own notes, dishes, exercises, Notion data – stays as written.
import { EN, PATTERNS } from './lang-en.js';

export const LANGS = [['de', 'Deutsch'], ['en', 'English']];
export const langOf = store => (store && store.get('ui.lang') === 'en' ? 'en' : 'de');

const NUM = /\d+(?:[.,:]\d+)*/g;
// text with its numbers as {n}, the numbers in order
const split = t => { const nums = t.match(NUM) || []; return { key: t.replace(NUM, '{n}'), nums }; };
const refill = (s, nums) => { let i = 0; return s.replace(/\{n\}/g, () => (i < nums.length ? nums[i++] : '')); };

// key (with {n}) → English key, or null
function lookup(key, depth = 0) {
  if (Object.prototype.hasOwnProperty.call(EN, key)) return EN[key];
  if (depth > 6) return null;
  for (const [re, out] of PATTERNS) {
    const m = re.exec(key);
    if (!m) continue;
    // captured parts are translated too where possible, otherwise kept
    return out.replace(/\$(\d)/g, (_, i) => { const g = m[+i] || ''; return lookup(g, depth + 1) ?? g; });
  }
  if (key.includes(' · ')) {
    const parts = key.split(' · '), done = parts.map(p => lookup(p, depth + 1));
    if (done.some(x => x !== null)) return parts.map((p, i) => done[i] ?? p).join(' · ');
  }
  // a list "a, b, c": only when every item is known (sentences with commas stay whole)
  if (key.includes(', ')) {
    const parts = key.split(', '), done = parts.map(p => lookup(p, depth + 1));
    if (done.every(x => x !== null)) return done.join(', ');
  }
  return null;
}

export function tr(text) {
  if (!text || !/[A-Za-zÄÖÜäöüß]/.test(text)) return text;
  const lead = text.match(/^\s*/)[0], tail = text.match(/\s*$/)[0], core = text.trim().replace(/\s+/g, ' ');
  const { key, nums } = split(core), en = lookup(key);
  return en === null ? text : lead + refill(en, nums) + tail;
}

// ---- the page ----
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
// the person's own writing is never touched; labels of input fields are
const KEEP = 'script,style,textarea,[contenteditable],.md,.nbody,.ing,[data-keep]';
const KEEP_ATTR = '.nbody,[data-keep]';
const attrs = el => { if (el.closest(KEEP_ATTR)) return; for (const a of ATTRS) if (el.hasAttribute(a)) { const v = el.getAttribute(a), t = tr(v); if (t !== v) el.setAttribute(a, t); } };
function translateNode(n) {
  if (n.nodeType === 3) {
    if (n.parentElement && n.parentElement.closest(KEEP)) return;
    const t = tr(n.nodeValue);
    if (t !== n.nodeValue) n.nodeValue = t;
    return;
  }
  if (n.nodeType !== 1) return;
  attrs(n);
  const w = n.ownerDocument.createTreeWalker(n, 5 /* elements and text */);
  for (let c = w.nextNode(); c; c = w.nextNode()) if (c.nodeType === 1) attrs(c); else translateNode(c);
}

export function startTranslation(doc) {
  doc.documentElement.lang = 'en';
  const title = () => { const t = tr(doc.title); if (t !== doc.title) doc.title = t; };
  translateNode(doc.body);
  title();
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'characterData') translateNode(m.target);
      else if (m.type === 'attributes') translateNode(m.target);
      else for (const n of m.addedNodes) translateNode(n);
    }
    title();
  }).observe(doc.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
