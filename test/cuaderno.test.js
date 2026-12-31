'use strict';
/* Pruebas de «Por confirmar» (2.7.0): la app de verdad contra el Codigo.gs de verdad, con una hoja de Google simulada.
   Todos los datos son inventados: el repositorio es público. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { servidor, pagina, guardar, guardado, cerrar } = require('./comun.js');

const DIR = path.join(__dirname, '..'), URL_S = 'https://script.google.com/macros/s/prueba/exec', CLAVE = 'CAMBIA-ESTA-CLAVE';
const LISTA = "typeof state !== 'undefined' && !!state && !!document.querySelector('#view').children.length";

/* ---------- Hoja de Google simulada ---------- */
const aFecha = (s) => new Date(s + 'T12:00:00Z');
class Hoja {
  constructor(filas, max = 1000) { this.f = filas; this.max = max; }
  getLastRow() { let n = this.f.length; while (n && !(this.f[n - 1] || []).some((v) => v !== '' && v != null)) n--; return n; }
  getMaxRows() { return this.max; }
  insertRowsAfter(_, n) { this.max += n; }
  getRange(r, c, nr = 1, nc = 1) {
    const h = this;
    const rg = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => ((h.f[r - 1 + i] || [])[c - 1 + j] ?? ''))),
      getValue: () => rg.getValues()[0][0],
      setValues(v) { assert.ok(r - 1 + nr <= h.max, 'escribe fuera de la hoja'); v.forEach((x, i) => { const f = (h.f[r - 1 + i] = h.f[r - 1 + i] || []); x.forEach((y, j) => { f[c - 1 + j] = typeof y === 'string' && y[0] === "'" ? y.slice(1) : y; }); }); return rg; },
      setValue: (v) => rg.setValues([[v]]),
      clearContent: () => rg.setValues(Array.from({ length: nr }, () => Array(nc).fill(''))),
    };
    for (const k of ['setNumberFormat', 'setFontWeight', 'setBackground', 'setFontColor']) rg[k] = () => rg;
    return rg;
  }
}
function google({ viejo = false } = {}) {
  const C = { Cuadernos: [['ID cliente']], Tratamientos: [['ID tratamiento']], Recetas: [['ID receta']], Parcelas: [['ID cliente']], 'Personal y equipos': [['ID cliente']] };
  C.Cuadernos.push(['C901', 'Cliente Uno', aFecha('2027-01-01'), 'Sí']);
  C.Parcelas.push(['C901', 'Cliente Uno', 'Finca Alta', '30:29:0:0:1:2:3', 'Limonero', '', 1.5, '', '', '', 1.5, '', '', ''], ['C901', 'Cliente Uno', 'Finca Alta', '30:29:0:0:1:2:4', 'Limonero', '', 0.5, '', '', '', 0.5, '', '', '']);
  C['Personal y equipos'].push(['C901', 'Aplicador', 'Aplicador Inventado'], ['C901', 'Equipo', 'Atomizador Inventado']);
  const registro = [], libro = { getSheetByName: (n) => (hojas[n] ? hojas[n] : null), getSpreadsheetTimeZone: () => 'Europe/Madrid' };
  const hojas = Object.fromEntries(Object.entries(C).map(([k, v]) => [k, new Hoja(v, 3)]));
  const copia = { estado: '', rev: 0 };
  const ctx = {
    Logger: { log: (t) => registro.push(t) },
    MimeType: { GOOGLE_SHEETS: 'gs' }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { createTextOutput: (t) => ({ setMimeType: () => t }), MimeType: { JSON: 'json' } },
    Utilities: { formatDate: (d) => d.toISOString().slice(0, 10), parseDate: (s) => aFecha(s) },
    DriveApp: { getFilesByName: () => { const xs = [{ isTrashed: () => false, getMimeType: () => 'gs' }]; return { hasNext: () => xs.length > 0, next: () => xs.pop() }; } },
    SpreadsheetApp: { open: () => libro, flush() {} },
  };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(DIR, 'google-sheets/Codigo.gs'), 'utf8'), ctx);
  const pide = (req) => {
    if (viejo && req.accion === 'cuaderno') return { ok: false, error: 'accion desconocida' };
    if (req.accion === 'bajar') return { ok: true, estado: copia.estado, rev: copia.rev, fecha: '' };
    if (req.accion === 'subir') { copia.estado = req.estado; copia.rev++; return { ok: true, rev: copia.rev, calendario: { ok: true, eventos: 0 } }; }
    return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ clave: CLAVE, ...req }) } }));
  };
  return { hojas, pide, probar: () => { ctx.probarCuaderno(); return registro.pop(); }, filas: (n) => C[n].slice(1).filter((r) => r[0]) };
}

const receta = (x) => ({ id: 'r1', fecha: '2027-01-05', cli: 'c1', fin: 'F901', finNom: 'Finca Alta', cultivo: 'Limonero', problema: 'Piojo blanco', plazo: '30 días', prods: [{ nombre: 'Producto Inventado', tipo: 'sc', dv: '1,5', du: 'L' }, { nombre: 'Corrector Inventado', tipo: 'ph', dv: '500', du: 'ml' }], cond: '', obs: '', ts: 1, ...x });
const datos = () => ({
  v: 1, clientes: [{ id: 'c1', mid: 'C901', nombre: 'Cliente Uno', ases: true, alta: '2026-01', baja: null }, { id: 'c2', mid: 'C902', nombre: 'Cliente Dos', ases: true, alta: '2026-01', baja: null }, { id: 'c3', mid: 'C903', nombre: 'Francis Inventado', ases: true, alta: '2026-01', baja: null }],
  fincasNuevas: [], visitas: [], trat: [receta(), receta({ id: 'r0', fecha: '2026-12-20' }), receta({ id: 'r2', cli: 'c2', fin: 'F902', finNom: 'Finca Baja' }), receta({ id: 'r3', cli: 'c3', fin: '', finNom: '' })], años: {}, tareas: [], hechas: [],
});
const MX_DATOS = { clientes: [['C901', 'Cliente Uno', 'Cliente'], ['C902', 'Cliente Dos', 'Cliente'], ['C903', 'Francis Inventado', 'Propio']].map(([id, nombre, tipo]) => ({ id, nombre, tipo, alias: [], servicios: ['Asesoría'], estado: 'Activo' })), fincas: [{ id: 'F901', nombre: 'Finca Alta', clienteId: 'C901', cultivos: ['Limonero'], alias: [], ha: 9 }, { id: 'F902', nombre: 'Finca Baja', clienteId: 'C902', cultivos: ['Limonero'], alias: [], ha: 3 }], productos: [] };

async function abre(t, g) {
  const s = await servidor(DIR), p = await pagina(process.env.PC ? { viewport: { width: 1280, height: 800 } } : {});
  t.after(async () => { await p.context().close(); await s.parar(); }); // también si falla: si no, la prueba no acabaría nunca
  await p.clock.install({ time: new Date('2027-01-12T10:00:00') });
  p.red = true;
  await p.context().route('https://script.google.com/**', async (r) => { if (!p.red) return r.abort(); r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(g.pide(JSON.parse(r.request().postData()))) }); });
  await p.goto(s.url); await p.waitForFunction(LISTA);
  await guardar(p, s.url, 'asesor', { state: datos(), sync: { url: URL_S, clave: CLAVE, enabled: true, dirty: false, rev: 0, lastError: '' }, mx: { url: '', clave: '', data: MX_DATOS } });
  await p.goto(s.url); await p.waitForFunction(LISTA);
  const fin = () => assert.deepEqual(p.errores, []);
  return { p, s, fin };
}
const aTrat = async (p) => { await p.click('.tab[data-tab="sanidad"]'); await p.click('[data-sseg="trat"]'); };
// Espera a que la hoja quede como debe: lo que se pulsa se guarda primero en el móvil y se envía después
async function hasta(p, f, que) { for (let i = 0; i < 50; i++) { if (f()) break; await p.waitForTimeout(50); } assert.ok(f(), que); await p.waitForFunction(() => !CUI.estado().cola.length); }
async function rellena(p, { fecha = '2027-01-10', caldo = '2000' } = {}) { await p.fill('[data-f="fecha"]', fecha); await p.fill('[data-f="caldo"]', caldo); }
const foto = async (p, n) => { if (process.env.FOTOS) await p.screenshot({ path: path.join(process.env.FOTOS, n + '.png'), fullPage: false }); };

test('confirma una receta completa y no la repite', async (t) => {
  const g = google(), { p, fin } = await abre(t, g);
  await aTrat(p); await p.waitForSelector('[data-cuconf]');
  assert.deepEqual(await p.$$eval('[data-cuconf]', (xs) => xs.map((x) => x.dataset.cuconf)), ['r1']); // ni la de 2026, ni la del cliente sin cuaderno, ni la propia
  assert.equal(await p.innerText('#badgeSan'), '1');
  await foto(p, '1-lista');
  await p.click('[data-cuconf]');
  assert.equal(await p.inputValue('[data-f="ha"]'), '2'); // la suma de sus parcelas, no las 9 ha del maestro
  assert.equal(await p.inputValue('[data-f="aplic"]'), 'Aplicador Inventado');
  await p.click('#cuOk'); assert.match(await p.innerText('#cuErr'), /fecha/);
  await rellena(p);
  assert.deepEqual(await p.$$eval('[data-c="cant"]', (xs) => xs.map((x) => x.value)), ['1', '3']); // 500 ml y 1,5 L por 1000 L, con 2000 L
  await foto(p, '2-formulario');
  await p.click('#cuOk'); await p.waitForSelector('.sheet', { state: 'detached' }); await hasta(p, () => g.filas('Tratamientos').length === 2, 'se guarda en la hoja');
  const T = g.filas('Tratamientos'); assert.equal(T.length, 2);
  const r = T[1];
  assert.equal(r.length, 36); assert.equal(r[2], 'C901'); assert.ok(r[4] instanceof Date); assert.equal(r[4].toISOString().slice(0, 10), '2027-01-10');
  assert.deepEqual([r[5], r[6], r[7], r[9], r[12], r[15], r[16], r[17], r[18], r[19], r[20], r[26], r[27], r[28]], ['Finca Alta', 'F901', '30:29:0:0:1:2:3, 30:29:0:0:1:2:4', 2, 'Producto Inventado', 'Sí', 3, 'L', 1.5, 2000, '30', 'r1', '1,5 L', 'Registrado']);
  assert.equal(T[0][15], 'No'); assert.match(r[8], /Limonero/); assert.match(r[11], /Aspidiotus nerii/);
  assert.deepEqual(g.filas('Recetas').map((x) => x.slice(0, 3)), [['r1', 'C901', 'ok']]);
  assert.equal(await p.$('[data-cuconf]'), null);
  // El estado compartido entre aparatos no cambia: las recetas siguen igual
  assert.deepEqual((await guardado(p, 'asesor', 'state')).trat.find((t) => t.id === 'r1').prods, receta().prods);
  // En el detalle sale dónde y cuándo se hizo
  await p.click('[data-trat="r1"]'); assert.match(await p.innerText('.sheet-body'), /Finca Alta\s*10\/01\/2027/);
  fin();
});

test('sin conexión se confirma igual, se guarda al cerrar la app y se envía una sola vez al volver', async (t) => {
  const g = google(), { p, s, fin } = await abre(t, g);
  await aTrat(p); await p.waitForSelector('[data-cuconf]');
  await p.context().setOffline(true); p.red = false;
  await p.click('[data-cuconf]'); await rellena(p); await p.click('#cuOk'); await p.waitForSelector('.sheet', { state: 'detached' });
  assert.equal(g.filas('Tratamientos').length, 0); assert.equal(await p.$('[data-cuconf]'), null); assert.match(await p.innerText('#view'), /Confirmados sin enviar \(1\)/);
  await p.context().setOffline(false); await p.goto(s.url); await p.waitForFunction(LISTA); // se cierra y se abre, todavía sin llegar a Google
  assert.equal((await guardado(p, 'asesor', 'cuaderno')).cola.length, 1);
  const op = (await guardado(p, 'asesor', 'cuaderno')).cola;
  g.pide({ accion: 'cuaderno', ops: op }); // llegó a la hoja pero la respuesta se perdió
  p.red = true; await p.evaluate(() => CUI.refrescar()); await p.waitForFunction(() => !CUI.estado().cola.length);
  assert.equal(g.filas('Tratamientos').length, 2); assert.equal(g.filas('Recetas').length, 1); assert.equal((await p.evaluate(() => CUI.estado().choques.length)), 0);
  fin();
});

test('si el panel ya la había confirmado, no se duplica: avisa y decide él', async (t) => {
  const g = google(), { p, fin } = await abre(t, g);
  await aTrat(p); await p.waitForSelector('[data-cuconf]');
  g.hojas.Recetas.f.push(['r1', 'C901', 'ok', aFecha('2027-01-11')]); // en el panel, después de que la app leyera la hoja
  await p.click('[data-cuconf]'); await rellena(p); await p.click('#cuOk');
  await p.waitForSelector('.cu-ch'); await foto(p, '3-choque');
  assert.equal(g.filas('Tratamientos').length, 0);
  await p.click('[data-cufuerza]'); await p.click('[data-cufuerza]'); await hasta(p, () => g.filas('Tratamientos').length === 2, 'guarda los dos'); assert.equal(g.filas('Recetas').length, 1); assert.equal(await p.$('.cu-ch'), null);
  fin();
});

test('descartar y recuperar; varias fincas con la misma receta', async (t) => {
  const g = google(), { p, fin } = await abre(t, g);
  await aTrat(p); await p.click('[data-cuconf]'); await p.click('#cuNo'); await p.click('#cuNo'); await hasta(p, () => g.filas('Recetas')[0]?.[2] === 'no', 'descartada');
  await p.click('summary:has-text("Descartadas")'); await p.click('[data-curec]'); await hasta(p, () => !g.filas('Recetas').length, 'recuperada');
  await p.click('[data-cuconf]'); await rellena(p); await p.check('[data-f="queda"]'); await p.click('#cuOk'); await hasta(p, () => g.filas('Tratamientos').length === 2, 'primera finca'); await p.waitForSelector('.cu-row:has-text("Ya hecho")');
  assert.equal(g.filas('Recetas').length, 0); assert.match(await p.innerText('.cu-row'), /Ya hecho/);
  await p.click('[data-cuconf]'); await p.selectOption('[data-f="fincaS"]', '__otra'); await p.fill('[data-f="finca"]', 'Finca Nueva'); await p.fill('[data-f="ha"]', '1'); await rellena(p); await p.click('#cuOk'); await hasta(p, () => g.filas('Tratamientos').length === 4 && g.filas('Recetas').length === 1, 'segunda finca'); assert.equal(g.filas('Recetas')[0][2], 'ok');
  fin();
});

test('casilla del cuaderno: la misma lista que el panel, y nunca en el cliente propio', async (t) => {
  const g = google(), { p, fin } = await abre(t, g);
  await aTrat(p); await p.waitForSelector('[data-cuconf]'); await p.click('.tab[data-tab="clientes"]');
  assert.equal(await p.$$eval('.tag-cuad', (x) => x.length), 1);
  await p.click('[data-ficha="c2"]'); await p.click('[data-cuad="c2"]'); await hasta(p, () => g.filas('Cuadernos').length === 2, 'cliente apuntado');
  assert.deepEqual([g.filas('Cuadernos')[1][0], g.filas('Cuadernos')[1][1], g.filas('Cuadernos')[1][3]], ['C902', 'Cliente Dos', 'Sí']);
  await p.waitForSelector('[data-cuad="c2"][aria-checked="true"]'); await foto(p, '4-ficha');
  await p.click('[data-cuad="c2"]'); await hasta(p, () => g.filas('Cuadernos')[1][3] === 'No', 'cliente quitado'); assert.equal(g.filas('Cuadernos').length, 2);
  await p.click('.sheet .x'); await p.click('[data-ficha="c3"]'); assert.equal(await p.$('[data-cuad]'), null); await p.click('.sheet .x');
  await aTrat(p); await p.click('[data-cu="clientes"]'); assert.equal(await p.$$eval('[data-cuad]', (x) => x.length), 2); await foto(p, '5-clientes');
  fin();
});

test('probarCuaderno lee la hoja y no escribe nada', () => {
  const g = google(), antes = JSON.stringify(g.hojas);
  assert.match(g.probar(), /1 cliente\(s\) en la lista y 0 línea\(s\).*Todo bien/); assert.equal(JSON.stringify(g.hojas), antes);
});

test('con el script antiguo avisa y el resto de la app sigue igual', async (t) => {
  const g = google({ viejo: true }), { p, fin } = await abre(t, g);
  await aTrat(p); await p.waitForFunction(() => CUI.estado().viejo); await p.waitForSelector('text=falta un paso');
  assert.equal(await p.$$eval('[data-trat]', (x) => x.length), 4);
  fin();
});

test.after(cerrar);
