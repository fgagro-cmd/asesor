'use strict';
/* Pruebas de la materia activa con su concentración (2.8.1). Registro y recetas inventados: el repositorio es público. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { servidor, pagina, guardar, guardado, cerrar } = require('./comun.js');

const DIR = path.join(__dirname, '..'), BASE = 'asesor';
const LISTA = "typeof state !== 'undefined' && !!state && !!document.querySelector('#view').children.length";
const prod = (reg, nombre, sustancias) => ({ id: reg, reg, nombre, estado: 'Vigente', formulado: '', titular: '', sustancias, denominaciones_comunes: [], otras_denominaciones: [], otros_nombres: [] });
const REG = [
  prod('ES-90001', 'COBRE INVENTADO', [['OXICLORURO DE COBRE', '', 38, '% (EXPR. EN CU)']]),
  prod('ES-90002', 'MEZCLA INVENTADA', [['CIMOXANILO', '', 2.85, '%'], ['FOSETIL-AL', '', 30, '%']]),
  prod('ES-90003', 'DIFUSOR INVENTADO', [['FEROMONA', '', 1100, 'mg/difusor']]),
  prod('ES-90004', 'HONGO INVENTADO', [['HONGO', '', 0, '5x10E8 UFC/g']]),
];
const p1 = (o) => ({ nombre: 'Cobre X', tipo: 'wp', dv: '2', du: 'kg', reg: 'ES-90001', ...o });

test('concentración del Registro, y lo guardado sin ella se completa una sola vez', async (t) => {
  const s = await servidor(DIR), p = await pagina();
  t.after(async () => { await p.context().close(); await s.parar(); });
  await p.goto(s.url); await p.waitForFunction(LISTA);
  await guardar(p, s.url, BASE, { state: { v: 1, clientes: [{ id: 'c1', nombre: 'Cliente Prueba', ases: true, alta: '2026-01', baja: null }], fincasNuevas: [], visitas: [], años: {}, tareas: [], hechas: [],
    productos: [{ id: 'q1', nombre: 'Cobre X', tipo: 'wp', reg: 'ES-90001', ma: 'Oxicloruro de cobre' }, { id: 'q2', nombre: 'Foliar X', tipo: 'fert', reg: 'no' }],
    trat: [{ id: 't1', fecha: '2027-01-15', cli: 'c1', fin: null, finNom: '', cultivo: 'Limonero', problema: 'Aguado', plazo: '', cond: '', obs: '', ts: 1, prods: [p1({ ma: 'Oxicloruro de cobre' }), p1({ nombre: 'Otro', ma: 'Lo que puse yo' }), p1({ nombre: 'Fuera', reg: 'ES-99999', ma: 'Rara' })] }] } });
  await p.goto(s.url); await p.waitForFunction(LISTA);
  const r = await p.evaluate(async (P) => {
    await GAIA.cargar(async (n) => (n === 'productos.json' ? P : n === 'usos.json' ? { cultivos: [], plagas: [], usos: P.map(() => []) } : { fecha: '2027-01-01' }));
    return P.map((x) => GAIA.conMateria(x)).concat(GAIA.completaMa('CIMOXANILO + FOSETIL-AL', 'ES-90002'));
  }, REG);
  assert.deepEqual(r, ['Oxicloruro de cobre 38%', 'Cimoxanilo 2,85% + fosetil-al 30%', 'Feromona 1100 mg/difusor', 'Hongo 5x10E8 UFC/g', 'Cimoxanilo 2,85% + fosetil-al 30%']);
  await p.evaluate(async () => { await RG.completar(); await saveChain; });
  const g = await guardado(p, BASE, 'state');
  assert.deepEqual(g.trat[0].prods.map((x) => x.ma), ['Oxicloruro de cobre 38%', 'Lo que puse yo', 'Rara']);
  assert.deepEqual(g.productos.map((x) => [x.reg, x.ma]), [['ES-90001', 'Oxicloruro de cobre 38%'], ['no', undefined]]);
  assert.equal(await p.evaluate(async () => { const a = state; await RG.completar(); return a === state; }), true);
  await p.evaluate(() => abrirTrat('t1'));
  assert.match(await p.innerText('.sheet .rt'), /ES-90001 · Oxicloruro de cobre 38%/);
  assert.deepEqual(p.errores, []);
});

test.after(cerrar);
