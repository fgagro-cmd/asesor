'use strict';
/* Pruebas del plazo de seguridad automático (2.8.2). Registro y recetas inventados: el repositorio es público. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { servidor, pagina, guardar, guardado, cerrar } = require('./comun.js');

const DIR = path.join(__dirname, '..'), BASE = 'asesor';
const LISTA = "typeof state !== 'undefined' && !!state && !!document.querySelector('#view').children.length";
const NOM = ['CATORCE', 'TREINTA', 'NOPROCEDE', 'VARIOS', 'RARO', 'SOLOVID', 'DOBLE'];
const P = NOM.map((n, i) => ({ id: 'i' + i, reg: 'ES-9000' + i, nombre: n, estado: 'Vigente', formulado: '', titular: '', trozo: 0, sustancias: [['Materia' + i, '', 10, '%']], denominaciones_comunes: [], otras_denominaciones: [], otros_nombres: [] }));
const U = { cultivos: [['01010101000000', 'Limonero'], ['01020202000000', 'Vid']], plagas: [['1', 'Araña'], ['2', 'Piojo']], unidades: ['l/ha'],
  plazos: ['14', '30', 'NP', '7', '21 (POST-FLORACIÓN)', 'NO PROCEDE'],
  usos: [[[0, 0, 1, 2, 0, 0], [0, 1, 1, 2, 0, 0]], [[0, 0, 1, 2, 0, 1], [0, 1, 1, 2, 0, 1]], [[0, 0, 1, 2, 0, 2], [0, 1, 1, 2, 0, 5]], [[0, 0, 1, 2, 0, 3], [0, 1, 1, 2, 0, 0]], [[0, 0, 1, 2, 0, 4]], [[1, 0, 1, 2, 0, 0]], [[0, 0, 1, 2, 0, 3], [0, 0, 1, 2, 0, 1]]] };

test('plazo de seguridad automático', async (t) => {
  const s = await servidor(DIR), p = await pagina();
  t.after(async () => { await p.context().close(); await s.parar(); });
  await p.goto(s.url); await p.waitForFunction(LISTA);
  await guardar(p, s.url, BASE, { state: { v: 1, clientes: [{ id: 'c1', nombre: 'Cliente Prueba', ases: true, alta: '2026-01', baja: null }], fincasNuevas: [], visitas: [], años: {}, tareas: [], hechas: [], trat: [],
    productos: [...NOM.map((nombre, i) => ({ id: 'q' + i, nombre, tipo: 'sc' })), { id: 'qx', nombre: 'DESCONOCIDO', tipo: 'sc' }, { id: 'qf', nombre: 'FOLIAR', tipo: 'fert' }] } });
  await p.goto(s.url); await p.waitForFunction(LISTA);
  await p.evaluate(([P, U]) => GAIA.cargar(async (n) => (n === 'productos.json' ? P : n === 'usos.json' ? U : n === 'meta.json' ? { fecha: '2027-01-01' } : {})), [P, U]);
  const abre = (prods, o = {}) => p.evaluate(([prods, o]) => abrirTratForm({ base: { cli: 'c1', cultivo: 'Limonero', problema: '', prods: prods.map((x) => (typeof x === 'string' ? { nombre: x, tipo: x === 'FOLIAR' ? 'fert' : 'sc', dv: '1', du: 'L' } : x)), ...o } }), [prods, o]);
  const ve = async () => [await p.inputValue('#tfPlazo'), (await p.isHidden('#tfPlazoH')) ? '' : await p.innerText('#tfPlazoH')];
  const caso = async (prods, plazo, re, o) => { await abre(prods, o); const [v, h] = await ve(); assert.equal(v, plazo, prods.join('+')); assert.match(h, re); };

  await caso(['CATORCE'], '14 días', /Según el Registro/);
  await caso(['CATORCE', 'TREINTA', 'FOLIAR', 'NOPROCEDE'], '30 días', /más largo, por TREINTA/);
  await caso(['NOPROCEDE'], 'No procede', /Según el Registro/);
  await caso(['VARIOS'], '14 días', /7 días o 14 días/);
  await caso(['VARIOS'], '7 días', /^Según el Registro\. Puedes cambiarlo\.$/, { problema: 'Araña' });
  await caso(['DOBLE'], '30 días', /7 días o 30 días/, { problema: 'Araña' }); // dos filas iguales salvo en el plazo
  await caso(['CATORCE', 'RARO'], '', /RARO: el Registro dice «21 \(POST-FLORACIÓN\)».*14 días/);
  await caso(['CATORCE', 'DESCONOCIDO'], '', /DESCONOCIDO: elige/);
  await caso(['SOLOVID'], '', /sin uso autorizado para Limonero/);
  await caso(['CATORCE'], '', /falta el cultivo/, { cultivo: '' });
  await caso(['FOLIAR'], '', /^$/);
  await caso(['TREINTA'], '14 días', /Lo has puesto tú.*30 días/, { plazo: '14 días' }); // lo suyo no se pisa
  assert.ok(await p.evaluate(() => document.querySelector('#tfPlazoH').classList.contains('warn')));
  await p.click('[data-rp]'); assert.equal((await ve())[0], '30 días');

  // Repetir una receta: el plazo que ya era el del Registro sigue siendo automático al cambiar de producto
  await caso(['CATORCE'], '14 días', /Según el Registro/, { plazo: '14 días' });
  await p.selectOption('[data-ps="0"]', 'TREINTA'); assert.equal((await ve())[0], '30 días');
  await p.selectOption('[data-ps="0"]', 'RARO'); assert.equal((await ve())[0], '');
  await p.fill('#tfPlazo', '40'); await p.press('#tfPlazo', 'Tab');
  await p.selectOption('[data-ps="0"]', 'CATORCE'); assert.equal((await ve())[0], '40');

  // Al guardar, llega a la receta y a la imagen
  await abre(['CATORCE', 'TREINTA']); await p.click('#tfG'); await p.waitForSelector('.rt-plazo');
  assert.match(await p.innerText('.rt-plazo'), /30 días/);
  await p.evaluate(() => saveChain);
  assert.equal((await guardado(p, BASE, 'state')).trat[0].plazo, '30 días');
  assert.deepEqual(p.errores, []);
});

test.after(cerrar);
