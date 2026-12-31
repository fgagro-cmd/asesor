'use strict';
/* Pruebas de la imagen de la recomendación y su logo (2.8.0). Datos y logo inventados: el repositorio es público. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { servidor, pagina, guardar, guardado, cerrar } = require('./comun.js');

const DIR = path.join(__dirname, '..'), BASE = 'asesor';
const LISTA = "typeof state !== 'undefined' && !!state && !!document.querySelector('#view').children.length";
const datos = (ajustes) => ({
  v: 1, clientes: [{ id: 'c1', mid: 'C901', nombre: 'Cliente Prueba', ases: true, alta: '2026-01', baja: null }], fincasNuevas: [], visitas: [], años: {}, tareas: [], hechas: [], ajustes: { marca: 'Marca Prueba', ...ajustes },
  trat: [{ id: 't1', fecha: '2027-01-15', cli: 'c1', fin: null, finNom: 'Finca Prueba', cultivo: 'Limonero', problema: 'Araña <roja>', plazo: '14 días', cond: 'Sin viento.', obs: '', ts: 1,
    prods: [{ nombre: 'Aceite Inventado', tipo: 'ec', dv: '10', du: 'L', reg: 'ES-00001' }, { nombre: 'Corrector de pH', tipo: 'ph', dv: '0,5', du: 'L' }] }],
});
const abrir = async (t, aj) => {
  const s = await servidor(DIR), p = await pagina({ viewport: { width: 360, height: 780 } });
  t.after(async () => { await p.context().close(); await s.parar(); });
  await p.goto(s.url); await p.waitForFunction(LISTA); await guardar(p, s.url, BASE, { state: datos(aj) });
  await p.goto(s.url); await p.waitForFunction(LISTA);
  return p;
};
const crear = async (p) => {
  await p.evaluate(() => abrirTrat('t1'));
  const txt = await p.innerText('.sheet .rt');
  assert.ok(await p.evaluate(() => { const r = document.querySelector('.sheet .rt'); return r.scrollWidth <= r.clientWidth + 1; }), 'la tarjeta se sale por la derecha');
  if (process.env.CAPTURAS) await p.screenshot({ path: process.env.CAPTURAS + '/tarjeta.png' });
  await p.click('#tdI'); await p.waitForSelector('.imgres img');
  const img = await p.evaluate(async () => { const i = document.querySelector('.imgres img'); await i.decode(); return { w: i.naturalWidth, h: i.naturalHeight }; });
  if (process.env.CAPTURAS) await p.locator('.imgres img').screenshot({ path: process.env.CAPTURAS + `/imagen-${Date.now()}.png` });
  return { txt, img };
};

test('la imagen lleva todos los datos, en orden de mezcla, y se crea a 1200 px', async (t) => {
  const p = await abrir(t, {});
  const { txt, img } = await crear(p);
  for (const x of ['Marca Prueba', '15/01/2027', 'Cliente Prueba', 'Finca Prueba', 'Limonero', 'Araña <roja>', '14 días', '10 L', '0,5 L', 'ES-00001', 'Sin viento.']) assert.ok(txt.includes(x), 'falta ' + x);
  assert.ok(txt.indexOf('Corrector de pH') < txt.indexOf('Aceite Inventado'));
  assert.ok(!/OBSERVACIONES|undefined/.test(txt));
  assert.equal(img.w, 1200);
  assert.deepEqual(p.errores, []);
});

test('el logo se elige en Ajustes, se guarda reducido, sale en la imagen y se puede quitar', async (t) => {
  const p = await abrir(t, {});
  // Peor caso: una foto grande con ruido
  const b64 = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1600; c.height = 700; const x = c.getContext('2d'), d = x.createImageData(1600, 700); for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : (i * 7919) % 251; x.putImageData(d, 0, 0); return c.toDataURL('image/png').split(',')[1]; });
  await p.evaluate(() => abrirAjustes());
  await p.setInputFiles('#ajLogo', { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await p.waitForSelector('.ajlogo img');
  await p.waitForTimeout(300);
  const l = (await guardado(p, BASE, 'state')).ajustes.logo;
  assert.ok(l.startsWith('data:image/') && l.length <= 60000, 'logo de ' + l.length);
  // viaja en la copia a los otros aparatos
  assert.equal(await p.evaluate(() => AL.fusionar(AL.migrar({}), state).st.ajustes.logo === state.ajustes.logo), true);
  const { txt } = await crear(p);
  assert.ok(!txt.includes('Marca Prueba'));
  assert.ok(await p.evaluate(() => AL.fmtFecha && !!state.ajustes.logo));
  await p.evaluate(() => abrirAjustes());
  await p.click('#ajLogoQ'); await p.waitForSelector('.ajlogo', { state: 'detached' });
  assert.equal(await p.evaluate(() => state.ajustes.logo), '');
  assert.deepEqual(p.errores, []);
});

test('con un logo estropeado sale el nombre y la imagen se crea igual', async (t) => {
  const p = await abrir(t, { logo: 'data:image/png;base64,AAAA' });
  const { img } = await crear(p);
  assert.equal(img.w, 1200);
});

test.after(cerrar);
