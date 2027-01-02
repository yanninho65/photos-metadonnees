// Web Worker of « Doublons »: { type: 'set', set } (see matcher() in dups.js) then { type: 'run', task } → pairs.
import { matcher } from './dups.js';

let run = null;
self.onmessage = ({ data: m }) => {
  try { let r = null; if (m.type === 'set') run = matcher(m.set); else r = run(m.task); self.postMessage({ id: m.id, ok: true, result: r }); }
  catch (e) { self.postMessage({ id: m.id, ok: false, error: String((e && e.message) || e) }); }
};
