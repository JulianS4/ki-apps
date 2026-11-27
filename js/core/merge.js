// Three-way merge for the sync: what this device changed and what the server changed since
// the last common state (`base`) are both kept. Lists of entries with an id and maps are merged
// entry by entry; only when the same value changed on both sides does `prefer` decide.
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isList = v => Array.isArray(v) && v.every(x => isObj(x) && typeof x.id === 'string');
const has = (o, k) => o !== undefined && o !== null && Object.prototype.hasOwnProperty.call(o, k);

export function equal(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (isObj(a)) {
    if (!isObj(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => has(b, k) && equal(a[k], b[k]));
  }
  return false;
}

// One entry present on both sides, on one side, or gone: the same rule for maps and lists.
function pick(base, inBase, l, inL, r, inR, prefer) {
  if (inL && inR) return { keep: true, v: merge(inBase ? base : undefined, l, r, prefer) };
  if (inL) return inBase && equal(l, base) ? { keep: false } : { keep: true, v: l };
  if (inR) return inBase && equal(r, base) ? { keep: false } : { keep: true, v: r };
  return { keep: false };
}

function mergeMap(base, l, r, prefer) {
  const out = {};
  for (const k of [...Object.keys(l), ...Object.keys(r).filter(k => !has(l, k))]) {
    const p = pick(base && base[k], has(base, k), l[k], has(l, k), r[k], has(r, k), prefer);
    if (p.keep) out[k] = p.v;
  }
  return out;
}

function mergeList(base, l, r, prefer) {
  const by = xs => new Map((xs || []).map(x => [x.id, x]));
  const B = by(base), L = by(l), R = by(r), out = [];
  for (const id of [...L.keys(), ...[...R.keys()].filter(id => !L.has(id))]) {
    const p = pick(B.get(id), B.has(id), L.get(id), L.has(id), R.get(id), R.has(id), prefer);
    if (p.keep) out.push(p.v);
  }
  return out;
}

export function merge(base, local, remote, prefer = 'remote') {
  if (equal(local, remote)) return local;
  if (base !== undefined && equal(local, base)) return remote;
  if (base !== undefined && equal(remote, base)) return local;
  if (isList(local) && isList(remote) && (base === undefined || isList(base))) return mergeList(base, local, remote, prefer);
  if (isObj(local) && isObj(remote) && (base === undefined || isObj(base))) return mergeMap(base, local, remote, prefer);
  return prefer === 'local' ? local : remote;
}
