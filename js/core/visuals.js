// Small fill visuals that show a share of a goal at a glance: a water glass, a protein shaker,
// a banknote for the savings goal, a battery for recovery. Pure SVG strings; the numbers are
// always in the label too, so the picture never carries the information alone.
import { esc } from './html.js';

export const level = (v, goal) => (typeof v === 'number' && Number.isFinite(v) && goal > 0 ? Math.max(0, Math.min(1, v / goal)) : 0);
const r1 = n => Math.round(n * 10) / 10;
const litres = ml => String(Math.round((ml || 0) / 10) / 100).replace('.', ',');
let uid = 0;

// A wave on top of the liquid; it drifts sideways unless motion is reduced.
const wave = (w, y) => `<path class="vwave" d="M-${w} ${y} q${w / 8} -4 ${w / 4} 0 t${w / 4} 0 t${w / 4} 0 t${w / 4} 0 t${w / 4} 0 t${w / 4} 0 t${w / 4} 0 t${w / 4} 0 V${y + 140} H-${w} Z"/>`;

export function glass({ ml = 0, goal = 2500, full = 3500 }) {
  const id = `vg${++uid}`, f = level(ml, full), y = r1((1 - f) * 106), gy = r1(10 + (1 - level(goal, full)) * 100);
  const shape = 'M12 8 H68 L61 112 Q60 116 56 116 H24 Q20 116 19 112 Z';
  return `<svg class="vis vglass" viewBox="0 0 80 124" role="img" aria-label="Wasser: ${litres(ml)} von ${litres(goal)} L">
  <defs><clipPath id="${id}"><path d="${shape}"/></clipPath></defs>
  <g clip-path="url(#${id})"><g class="vfill" transform="translate(0 ${y})">${wave(80, 10)}</g></g>
  <path class="vline vgoal" d="M14 ${gy} H66"/><path class="vrim" d="${shape}"/><path class="vshine" d="M20 16 L24 104"/></svg>`;
}

export function shaker({ g = 0, target = 0 }) {
  const id = `vs${++uid}`, f = level(g, target), y = r1((1 - f) * 100), over = target > 0 && g > target;
  const cup = 'M14 22 H66 L62 112 Q61 116 57 116 H23 Q19 116 18 112 Z';
  return `<svg class="vis vshake${over ? ' over' : ''}" viewBox="0 0 80 124" role="img" aria-label="Protein: ${Math.round(g || 0)} von ${Math.round(target || 0)} g">
  <defs><clipPath id="${id}"><path d="${cup}"/></clipPath></defs>
  <rect class="vcap" x="20" y="4" width="40" height="14" rx="4"/><rect class="vcap" x="34" y="0" width="12" height="6" rx="2"/>
  <g clip-path="url(#${id})"><g class="vfill" transform="translate(0 ${y})">${wave(80, 16)}</g></g>
  <path class="vrim" d="${cup}"/>${[40, 60, 80, 100].map(t => `<path class="vtick" d="M18 ${t} H26"/>`).join('')}</svg>`;
}

export function banknote({ have = 0, goal = 0, text = '' }) {
  const id = `vn${++uid}`, f = level(have, goal), p = Math.round(f * 100), w = r1(f * 228);
  return `<svg class="vis vnote" viewBox="0 0 240 120" role="img" aria-label="Sparziel zu ${p} % erreicht: ${esc(text)}">
  <defs><clipPath id="${id}"><rect x="6" y="6" width="228" height="108" rx="10"/></clipPath></defs>
  <rect class="vbase" x="6" y="6" width="228" height="108" rx="10"/>
  <g clip-path="url(#${id})"><rect class="vfill" x="6" y="6" width="${w}" height="108"/>${f > 0 && f < 1 ? `<rect class="vedge" x="${r1(4.5 + w)}" y="6" width="3" height="108"/>` : ''}</g>
  <rect class="vrim" x="6" y="6" width="228" height="108" rx="10"/><rect class="vline" x="16" y="16" width="208" height="88" rx="6"/>
  <circle class="vline" cx="120" cy="60" r="30"/><text class="vcur" x="120" y="72" text-anchor="middle">€</text>
  <text class="vpct" x="26" y="98">${p} %</text><text class="vpct" x="214" y="34" text-anchor="end">${p} %</text></svg>`;
}

export function battery({ sum = null, key = '' }) {
  const ok = typeof sum === 'number', w = r1(level(ok ? sum : 0, 15) * 92);
  return `<svg class="vis vbat ${esc(key)}" viewBox="0 0 120 56" role="img" aria-label="Erholung: ${ok ? `${sum} von 15` : 'Morgen-Check fehlt noch'}">
  <rect class="vrim" x="4" y="8" width="100" height="40" rx="8"/><rect class="vcap" x="106" y="20" width="8" height="16" rx="3"/>
  <rect class="vfill" x="8" y="12" width="${w}" height="32" rx="5"/>${ok ? '' : '<text class="vpct" x="54" y="33" text-anchor="middle">?</text>'}</svg>`;
}
