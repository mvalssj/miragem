import { CHAPTERS } from '/src/story.mjs';
import { writeFileSync } from 'node:fs';
const h = (s) => { let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; } return x.toString(16).padStart(8, '0'); };
const L = new Map(); const add = (s, x) => L.set(h(s + '|' + x), { s, x });
const walk = (o) => { if (Array.isArray(o)) return o.forEach(walk); if (o && typeof o === 'object') { if (Array.isArray(o.say)) o.say.forEach(([s, x]) => add(s, x)); if (o.allyMsg) add(...o.allyMsg); Object.values(o).forEach(walk); } };
walk(CHAPTERS); add('ECO', 'Ela está chamando reforços! Mirem no núcleo!'); add('ECO', 'O Colosso está sobrecarregado! Ele vai atirar mais rápido. Mirem no olho!');
writeFileSync('/w/lines.json', JSON.stringify(Object.fromEntries(L), null, 1));
console.log(L.size, 'falas');
