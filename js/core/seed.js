// The start plans live in the code until someone edits them. With a server they must be stored,
// so other devices, the API and Claude see and change the same plan. Called after a sync: what
// the server already has came in with the pull, so only plans nobody has yet are written.
import { DEF } from '../areas/training/plan-default.js';
import { DISHES, SUPPS, SHOP } from '../areas/food/data.js';

const clone = v => JSON.parse(JSON.stringify(v));
export const START = [['train.plan', DEF], ['food.dishes', DISHES], ['food.supps', SUPPS], ['food.shop', SHOP]];

// Returns the keys it wrote.
export function seedPlans(store) {
  const out = [];
  for (const [k, v] of START) if (store.get(k) == null && store.set(k, clone(v))) out.push(k);
  return out;
}
