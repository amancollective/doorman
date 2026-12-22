import { Store } from '../src/store.js';
import { Doorman } from '../src/core.js';
import * as sim from '../src/sim.js';

export const NOW = sim.DEMO_NOW;
export async function demo(opts = {}) {
  const g = sim.graph();
  const calls = [];
  const f = async (url, o = {}) => { calls.push({ url: String(url), method: o.method ?? 'GET', body: o.body }); return (opts.fetch ?? g)(url, o); };
  const d = await Doorman.create({ store: new Store({ now: () => NOW }), now: () => NOW, secret: 'test', fetch: f });
  if (!opts.empty) await sim.demoSetup(d);
  return { d, w: g.world, calls };
}
export const by = (d, from) => d.data.comments.find((c) => c.from === from);
