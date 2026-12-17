// 🖥 Petalwave se adapta al equipo: mira cuánta memoria (RAM) tiene, cuántos núcleos y qué tan rápido es el procesador
// (una prueba de ~40 ms al arrancar) y elige un nivel:
//   liviano    → hasta ~2,5 GB, 2 núcleos con poca memoria, o procesador lento: modo «máximo rendimiento» y lo justo en segundo plano
//   intermedio → hasta ~4,5 GB, 2 núcleos o procesador modesto: modo «equilibrado»
//   normal     → hasta 8 GB · completo → más de 8 GB: todo como lo configuraste
// Si elegiste el modo de rendimiento a mano, se respeta. Se puede apagar en ajustes → rendimiento.
import { P, api, toast, local } from './core.js';
import { perf, setPerf } from './custom.js';

const KEY = 'pw-hw';
export const TIERS = {
  liviano: { name: 'liviano', perf: 'maximo', desc: 'equipo con poca memoria o procesador lento' },
  intermedio: { name: 'intermedio', perf: 'equilibrado', desc: 'equipo modesto' },
  normal: { name: 'normal', perf: null, desc: 'equipo común' },
  completo: { name: 'completo', perf: null, desc: 'equipo potente' },
};
let hw = local.get(KEY, null);
export const hwInfo = () => hw;
export const hwTier = () => (P.get('perfAuto') === false || !hw ? 'normal' : hw.tier);
export const lowHw = () => hwTier() === 'liviano';

// cuántas vueltas de una cuenta fija entran en 40 ms (un Ryzen 5 de 2024 hace ~130; un Celeron viejo, ~20)
export function bench(ms = 40) {
  const end = performance.now() + ms;
  let n = 0, x = 0;
  while (performance.now() < end) {
    for (let i = 0; i < 20000; i++) x += Math.sqrt(i * 1.0001) * Math.sin(i);
    n++;
  }
  return n + (x > 0 ? 0 : 0);
}

export function tierOf({ ram, cores, speed }) {
  // speed: 1 = PC rápida de hoy. Un procesador muy lento baja de nivel aunque tenga mucha memoria
  const r = ram || 8, c = cores || 4, s = speed || 1;
  if (r <= 2.6 || c <= 1 || s < 0.22 || (c <= 2 && r <= 4.6)) return 'liviano';
  if (r <= 4.6 || c <= 2 || s < 0.45) return 'intermedio';
  if (r <= 8.5) return 'normal';
  return 'completo';
}

async function detect() {
  let ram = 0;
  // light=1: solo memoria y núcleos (en Windows, sin abrir PowerShell al arrancar)
  try { const s = await api.get('/api/sys?light=1'); ram = (+s.ramTotal || 0) / 1024; } catch {}
  if (!ram && navigator.deviceMemory) ram = navigator.deviceMemory;
  const cores = navigator.hardwareConcurrency || 0;
  // tres pruebas cortas y se queda con la mejor (la primera suele salir baja mientras arranca la página)
  const b = Math.max(bench(), bench(), bench());
  const speed = Math.round((b / 130) * 100) / 100;   // 130 = una PC rápida de 2024 (Ryzen 5 8500G) en la ventana de Linux
  return { ram: Math.round(ram * 10) / 10, cores, speed, at: Date.now() };
}

const GB = (x) => (x >= 10 ? Math.round(x) : String(Math.round(x * 10) / 10).replace('.', ',')) + ' GB';
export const hwText = (h = hw) => (h ? `${h.ram ? GB(h.ram) + ' de RAM · ' : ''}${h.cores ? h.cores + ' núcleos · ' : ''}procesador ${h.speed >= 0.7 ? 'rápido' : h.speed >= 0.45 ? 'normal' : h.speed >= 0.22 ? 'modesto' : 'lento'}` : 'todavía no medido');

// aplicar el nivel: solo cambia el modo de rendimiento si no lo elegiste vos
function apply(first) {
  if (P.get('perfAuto') === false || !hw) return;
  const t = TIERS[hw.tier], want = t.perf;
  if (!want || P.get('perfPicked') || perf() === want) return;
  // de un nivel más liviano a uno más pesado no se sube solo (por si lo bajaste a propósito)
  const order = ['calidad', 'equilibrado', 'maximo'];
  if (order.indexOf(perf()) > order.indexOf(want)) return;
  setPerf(want, true);
  if (first) toast(`🖥 adapté Petalwave a tu equipo: ${t.name}`, { sub: `${hwText()} · modo «${want === 'maximo' ? 'máximo rendimiento' : 'equilibrado'}»`, ms: 7000, action: { label: 'deshacer', fn: () => setPerf('calidad') } });
}

export async function initHw() {
  // medir cuando la página ya está tranquila (la prueba ocupa el procesador ~0,1 s)
  const run = async () => {
    const prev = hw;
    const h = await detect();
    h.tier = tierOf(h);
    hw = h; local.set(KEY, h);
    apply(!prev || prev.tier !== h.tier);
  };
  if (hw) apply(false);   // nivel ya conocido: se aplica enseguida, sin esperar la medición
  (window.requestIdleCallback || setTimeout)(run, { timeout: 4000 });
}
