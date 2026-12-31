'use strict';
/* GAIA · motor de consulta y revisión de fitosanitarios. No recomienda: compara lo anotado con el Registro del MAPA.
   Datos: carpeta gaia/ (los mismos ficheros que el buscador GAIA; se renuevan los lunes). Sin DOM, para poder usarlo en otras apps. */
(function (raiz) {
const sq = (s) => String(s ?? '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
const es = (n, d = 3) => (Number.isFinite(n) ? n.toLocaleString('es-ES', { maximumFractionDigits: d }) : '');
const f2 = (s) => { const m = /^(\d{4})[-/](\d\d)[-/](\d\d)/.exec(s || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const iso = (s) => String(s || '').slice(0, 10).replaceAll('/', '-');
let M = null, P = null, U = null, campos = null, porReg = null, cargando = null, leer = null;
const trozos = {};

function cargar(lector) {
  leer = lector || leer;
  if (!cargando) cargando = Promise.all(['meta.json', 'productos.json', 'usos.json'].map((n) => leer(n))).then(([m, p, u]) => {
    M = m; U = u; porReg = new Map(p.map((x, i) => [sq(x.reg), i]));
    campos = p.map((x) => [[x.reg, 'reg'], [x.nombre, 'nombre'], ...x.denominaciones_comunes.map((d) => [d[0], 'alias', d[1]]), ...x.otras_denominaciones.map((d) => [d, 'alias']), ...x.otros_nombres.map((d) => [d, 'alias']), ...x.sustancias.flatMap((s) => [[s[0], 'sust'], [s[1], 'sust']])].filter((c) => c[0]).map(([v, k, nota]) => ({ v, k, nota: nota || '', s: sq(v) })));
    P = p; return m;
  }).catch((e) => { cargando = null; throw e; });
  return cargando;
}
const listo = () => !!P;
const producto = (reg) => { const i = P && sq(reg) ? porReg.get(sq(reg)) : undefined; return i === undefined ? null : P[i]; };
const materia = (p) => p.sustancias.map((s) => s[0]).filter(Boolean).join(' + ');
/* «Oxicloruro de cobre 38%»: cada sustancia con su concentración y la unidad del Registro (casi siempre %; en difusores, mg o g) */
const concentracion = (s) => { const n = s[2], u = String(s[3] || '').trim(); return u.startsWith('%') ? (n > 0 ? es(n, 6) + '%' : '') : n > 0 && u && !/10E/i.test(u) ? `${es(n, 6)} ${u}` : u; };
const conMateria = (p) => { const t = p.sustancias.filter((s) => s[0]).map((s) => `${s[0].trim().toLowerCase()} ${concentracion(s)}`.trim()).join(' + '); return t.charAt(0).toUpperCase() + t.slice(1); };
/* Materia activa ya guardada → la misma con concentración. Si no es exactamente la del Registro (la escribiste tú), no se toca */
const completaMa = (ma, reg) => { const p = producto(reg); return p && (!sq(ma) || sq(ma) === sq(materia(p))) ? conMateria(p) : ma || ''; };
const mismaMa = (txt, ms) => String(txt || '').split(' + ').map(sq).some((x) => ms.some((m) => x === m || (x.startsWith(m) && /^\d/.test(x.slice(m.length)))));
const sinPar = (s) => String(s || '').replace(/\([^)]*\)/g, ' ');

/* Busca por nombre, denominación común, nº de registro o sustancia. Los vigentes primero. */
function buscar(texto, max = 12) {
  let q = sq(texto); if (!P || q.length < 2) return [];
  const r = /^es0*(\d{1,5})$/.exec(q); if (r) q = 'es' + r[1].padStart(5, '0');
  const ts = sinPar(texto).split(/\s+/).map(sq).filter((t) => t.length > 3), out = [];
  P.forEach((p, i) => {
    let b = null;
    for (const c of campos[i]) {
      let n = c.s === q ? 0 : c.s.startsWith(q) ? 2 : c.s.includes(q) ? 4 : 99;
      // «Acetamiprid Epik», «Carnadine (acetamiprid)»: vale una palabra suelta que sea el nombre o su comienzo
      if (n === 99) for (const t of ts) { const k = c.s === t ? 1 : c.s.startsWith(t) ? 5 : 99; if (k < n) n = k; }
      if (c.k === 'sust' && n < 99) n += 6;
      if (n < 99 && (!b || n < b.n)) b = { n, c };
    }
    if (b) out.push({ p, n: b.n + (p.estado === 'Vigente' ? 0 : 50), nombre: b.c.k === 'alias' ? b.c.v : p.nombre, nota: b.c.nota });
  });
  return out.sort((a, b) => a.n - b.n || a.nombre.localeCompare(b.nombre, 'es')).slice(0, max);
}
/* Solo si el nombre comercial (sin lo que va entre paréntesis) es exacto y lleva a un único registro vigente */
function exacto(texto) {
  const q = sq(sinPar(texto)); if (!P || q.length < 3) return null;
  const r = []; P.forEach((p, i) => { if (p.estado !== 'Vigente') return; const c = campos[i].find((x) => x.k !== 'sust' && x.s === q); if (c) r.push({ p, nombre: c.k === 'alias' ? c.v : p.nombre, nota: c.nota }); });
  return r.length === 1 ? r[0] : null;
}

/* ---------- Cultivos: del nombre que usa Francis a los del Registro ---------- */
const raizC = (c) => { c = c.trim(); while (c.endsWith('00') && c.length > 2) c = c.slice(0, -2); return c; };
const VACIAS = new Set(['para', 'los', 'las', 'del', 'con', 'nuevos', 'nuevas', 'viejos', 'viejas', 'fino', 'finos', 'verna', 'temprano', 'tardio', 'secano', 'riego', 'cultivo', 'cultivos', 'arboles', 'jovenes', 'mesa']);
const SINONIMOS = { chato: 'melocotonero', paraguayo: 'melocotonero', paraguaya: 'melocotonero', nectarina: 'melocotonero', nectarino: 'melocotonero', platerina: 'melocotonero', platerino: 'melocotonero', melocoton: 'melocotonero', albaricoque: 'albaricoquero', vina: 'vid', vinedo: 'vid', parral: 'vid', uva: 'vid', olivar: 'olivo', olivera: 'olivo', garrofero: 'algarrobo', kaki: 'caqui', persimon: 'caqui', noguera: 'nogal', pistacho: 'pistachero', satsuma: 'mandarino', brocoli: 'brecol', limon: 'limonero', naranja: 'naranjo', almendra: 'almendro', frutal: 'arbustos frutales' };
const llano = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const raizP = (w) => { const s = w.replace(/(?<=[^aeiou])es$|s$/, ''); return s.length > 4 ? s.replace(/[aeo]$/, '') : s; }; // olivos → oliv, limoneros → limoner, nogales → nogal
/* Devuelve los cultivos reconocidos: [{ palabra, cods: [código raíz] }]. Los códigos que no empiezan por 01 son producto ya cosechado: no valen para el campo. */
let campo = null;
function cultivos(texto) {
  if (!U) return [];
  if (!campo) campo = U.cultivos.filter((c) => c[0].startsWith('01')).map((c) => ({ cod: raizC(c[0]), ps: llano(c[1]).split('excepto')[0].split(/[^a-z]+/).filter((w) => w.length > 2 && !VACIAS.has(w)).map(raizP), orn: /ornament/i.test(c[1]) }));
  const out = [];
  for (const orig of String(texto || '').split(/[^\p{L}]+/u)) {
    const w = llano(orig); if (w.length < 3 || VACIAS.has(w)) continue;
    const sg = w.replace(/(?<=[^aeiou])es$|s$/, ''), sin = SINONIMOS[sg] || SINONIMOS[w], r = raizP(sin || w);
    const cs = sin === 'arbustos frutales' ? ['010102'] : campo.filter((c) => !c.orn && c.ps.includes(r)).map((c) => c.cod);
    // con «Cítricos» y «Naranjo» a la vista, basta el más general de los que comparten nombre
    if (cs.length && !out.some((o) => o.cods.join() === cs.join())) out.push({ palabra: orig.charAt(0).toUpperCase() + orig.slice(1).toLowerCase(), cods: cs });
  }
  return out;
}
/* ¿El cultivo autorizado (código) incluye el de la finca? Es el mismo o un grupo que lo contiene. */
const incluye = (codUso, cods) => { const a = raizC(codUso); return a.startsWith('01') && cods.some((b) => b === a || b.startsWith(a)); };

/* Nota (plazos de venta y uso) de la denominación con la que se vende */
const notaDe = (p, nombre) => { const c = campos[porReg.get(sq(p.reg))].find((x) => x.k === 'alias' && x.nota && x.s === sq(nombre)); return c ? c.nota : ''; };
function usos(p) {
  const i = porReg.get(sq(p.reg)), v = new Map();
  U.usos[i].forEach((u, n) => {
    const c = U.cultivos[u[0]], a = U.plagas[u[1]], d = dosisTxt(u);
    const clave = `${c[1].trim()} · ${a[1].trim()} (${d})`; if (!v.has(clave)) v.set(clave, { n, clave, cod: c[0], cultivo: c[1].trim(), plaga: a[1].trim(), min: u[2], max: u[3], ud: U.unidades[u[4]].trim(), plazo: U.plazos[u[5]].trim(), dosis: d });
  });
  return [...v.values()];
}
function dosisTxt(u) { const a = u[2], b = u[3], ud = U.unidades[u[4]].trim(); return a === 0 && b === 0 ? `sin cifra ${ud}`.trim() : `${b === 0 || a === b ? es(a, 6) : `${es(a, 6)}–${es(b, 6)}`} ${ud}`; }
/* Usos ordenados: primero los que incluyen todos los cultivos de la finca, luego alguno, luego el resto */
function usosPara(p, cultivo) {
  const cs = cultivos(cultivo);
  const xs = usos(p).map((u) => ({ ...u, cubre: cs.filter((c) => incluye(u.cod, c.cods)).length, de: cs.length }));
  return { cultivos: cs, si: xs.filter((u) => u.cubre > 0).sort((a, b) => b.cubre - a.cubre || a.plaga.localeCompare(b.plaga, 'es')), no: xs.filter((u) => !u.cubre) };
}
async function detalle(p) {
  const t = String(p.trozo).padStart(2, '0');
  if (!trozos[t]) trozos[t] = leer(`detalle-${t}.json`).catch((e) => { delete trozos[t]; throw e; });
  const d = (await trozos[t])[p.reg]; if (!d) return null;
  const T = d.textos;
  return { cond: d.condicionamiento || '', uso: (n) => { const e = d.usos[n]; return e && { volumen: T[e[0]], aplic: T[e[1]], intervalo: T[e[2]], bbch: T[e[3]], cond: T[e[4]], usuario: T[e[5]], ambito: T[e[6]], sistema: T[e[7]], metodo: T[e[8]], vmin: e[9], vmax: e[10], uvol: T[e[11]] }; } };
}

/* ---------- Revisión ---------- */
const UN = { l: ['L', 1], ml: ['L', 0.001], cc: ['L', 0.001], kg: ['kg', 1], g: ['kg', 0.001] };
/* «%» → por hL (1 % = 1 L o 1 kg por hL). Devuelve { por: 'ha'|'hl', tipo: 'L'|'kg'|'' , f } o null si no se puede comparar */
function unidad(ud) { const k = ud.toLowerCase().replace(/\s/g, ''); if (k === '%') return { por: 'hl', tipo: '', f: 1 }; const m = /^(l|ml|cc|kg|g)\/(ha|hl)$/.exec(k); return m ? { por: m[2], tipo: UN[m[1]][0], f: UN[m[1]][1] } : null; }
const maxAplic = (s) => { s = String(s || '').trim(); const m = /^(?:m[aá]x(?:imo)?\.?\s*)?(\d+)(?:\s*-\s*(\d+))?\.?$/i.exec(s); return m ? +(m[2] || m[1]) : null; };
const minInter = (s) => { const m = /^\s*(\d+)(?:\s*-\s*\d+)?\s*(?:d[ií]as?)?\.?\s*$/i.exec(String(s || '')); return m ? +m[1] : null; };
const plazoDias = (s) => { const m = /^\s*(\d+)\s*(?:d[ií]as?)?\s*$/i.exec(String(s || '')); return m ? +m[1] : null; };
/* Tope por hectárea escrito en las condiciones: «Dosis máxima de 500 g/Ha», «Sin superar 0,5 l/Ha». Se descarta si habla de caldo, de cobre o del año. */
function topeHa(txt) {
  for (const m of String(txt || '').matchAll(/(m[aá]xim[oa]s?|superar|exceder)([^.;\n]{0,45}?)(\d+(?:[.,]\d+)?)\s*(kg|g|l|ml|cc)\s*(?:de\s+(?:producto|formulado))?\s*(?:\/|por)\s*(?:ha\b|hect)([^.;\n]{0,40})/gi)) {
    const antes = String(txt).slice(Math.max(0, m.index - 45), m.index).split(/[.;\n]/).pop();
    if (/caldo|agua|volumen|siembra/i.test(antes) || /siembra|caldo|agua|volumen|cobre|\bcu\b|s\.?\s?a\.?\b|sustancia|activa|a[nñ]o|campa|ciclo|total/i.test(m[2] + ' ' + m[5])) continue;
    const [tipo, f] = UN[m[4].toLowerCase()]; return { v: parseFloat(m[3].replace(',', '.')) * f, tipo, txt: `${m[3]} ${m[4]}/ha` };
  }
  return null;
}
const TOL = 1.01; // el 1 % es redondeo
/* Con receta: true (app Asesor) la dosis va por 1000 L (caldo: 1000) y no hay superficie: se dice hasta qué caldo/ha se puede llegar.
   x: { p, uso (clave), det, cultivo, ha, caldo, cant, ud, fecha (ISO), plazo, nota (de la denominación), previos: [{ fecha, reg, ma, nombre }] }
   Devuelve [{ k: 'ok' | 'mal' | 'mira', t }]. «mal» = no cuadra con el Registro; «mira» = no se puede comprobar solo. */
function revisar(x) {
  const o = [], mete = (k, t) => o.push({ k, t }), { p, det } = x, cad = iso(p.caducidad), h = x.fecha || x.hoy;
  if (p.estado !== 'Vigente') mete('mal', `Producto cancelado${p.cancelacion ? ` el ${f2(p.cancelacion)}` : ''}. Límite de venta: ${f2(p.limite_venta) || 'sin fecha'}; mira hasta cuándo se podía usar.`);
  else if (cad && h && cad < h) mete('mal', `La autorización caducó el ${f2(cad)}, antes del tratamiento. Puede haberse prorrogado: mira la ficha.`);
  else if (cad && h && (new Date(cad) - new Date(h)) / 864e5 <= 60) mete('mira', `La autorización caduca el ${f2(cad)}.`);
  const fin = /P U\/A\/E:\s*(\d\d)\/(\d\d)\/(\d{4})/.exec(x.nota || ''); if (fin && h) mete(`${fin[3]}-${fin[2]}-${fin[1]}` < h ? 'mal' : 'mira', `Esta denominación tiene plazo de uso hasta el ${fin[1]}/${fin[2]}/${fin[3]}.`);
  const lista = usosPara(p, x.cultivo), us = [...lista.si, ...lista.no], u = us.find((y) => y.clave === x.uso);
  if (!u) {
    if (!us.length) mete('mira', 'El registro descargado no trae usos de este producto: mira la ficha.');
    else if (x.uso) mete('mal', 'El uso que elegiste ya no está en el Registro. Elige otro o mira la ficha.');
    else if (lista.cultivos.length && !lista.si.length) mete('mal', `No hay ningún uso autorizado para ${lista.cultivos.map((c) => c.palabra).join(' ni ')}.`);
    else mete('mira', 'Elige el cultivo y la plaga autorizados para revisar la dosis.');
    return o;
  }
  const d = det && det.uso(u.n), faltan = lista.cultivos.filter((c) => !incluye(u.cod, c.cods));
  if (!lista.cultivos.length) mete('mira', `No reconozco el cultivo «${x.cultivo || ''}»: comprueba que entra en «${u.cultivo}».`);
  else if (faltan.length) mete('mal', `El uso elegido (${u.cultivo}) no incluye ${faltan.map((c) => c.palabra).join(' ni ')}.`);
  else {
    const grupo = lista.cultivos.some((c) => !c.cods.includes(raizC(u.cod))), limita = grupo && d && /exclusiv|excepto|salvo|no incluye|s[oó]lo en|solamente|incluye/i.test(d.cond);
    mete(limita ? 'mira' : 'ok', `Autorizado en ${u.cultivo} para ${u.plaga}.${limita ? ' Las condiciones concretan qué cultivos entran: léelas.' : grupo ? ' Es un grupo que incluye tu cultivo.' : ''}`);
  }
  // Dosis
  const un = unidad(u.ud), porHa = x.cant / x.ha, porHl = x.cant / x.caldo * 100, tope = u.max || u.min;
  if (!un || !tope) mete('mira', `Dosis del Registro: ${u.dosis}. No se puede comparar sola: mira las condiciones.`);
  else if (!(x.cant > 0)) mete('mira', `Dosis autorizada: ${u.dosis}.`);
  else if (un.tipo && un.tipo !== x.ud) mete('mira', `Dosis autorizada: ${u.dosis}, y tú la anotas en ${x.ud}. Compruébala.`);
  else if (un.por === 'hl' && !(x.caldo > 0)) mete('mira', `Dosis autorizada: ${u.dosis}. Pon el caldo total para compararla.`);
  else if (un.por === 'ha' && x.receta) mete('mira', `Dosis autorizada: ${u.dosis}. Con la tuya no se puede pasar de ${es(tope * un.f / x.cant * 1000, 0)} L de caldo por hectárea.`);
  else if (un.por === 'ha' && !(x.ha > 0)) mete('mira', `Dosis autorizada: ${u.dosis}. Pon la superficie para compararla.`);
  else {
    const v = (un.por === 'ha' ? porHa : porHl) / un.f, t = `${es(v)} ${u.ud}`;
    if (v > tope * TOL) mete('mal', `Dosis por encima: ${t}, y el máximo es ${es(tope, 6)}.`);
    else if (v * TOL < u.min) mete('mira', `Dosis por debajo del mínimo: ${t}; autorizada ${u.dosis}.`);
    else mete('ok', `Dosis ${t}; autorizada ${u.dosis}.`);
  }
  if (d) {
    const th = topeHa(d.cond);
    if (th && x.ha > 0 && x.cant > 0 && th.tipo === x.ud) mete(porHa > th.v * TOL ? 'mal' : 'ok', `${porHa > th.v * TOL ? 'Pasa del' : 'Dentro del'} tope por hectárea de las condiciones (${th.txt}): pones ${es(porHa)} ${x.ud}/ha.`);
    if (th && x.receta && x.cant > 0 && th.tipo === x.ud) mete('mira', `Tope de ${th.txt}: con tu dosis no se puede pasar de ${es(th.v / x.cant * 1000, 0)} L de caldo por hectárea.`);
    const cv = x.caldo / x.ha;
    if (cv > 0 && /^l\/ha$/i.test(String(d.uvol || '').trim()) && (d.vmin > 0 || d.vmax > 0) && (cv * TOL < d.vmin || (d.vmax > 0 && cv > d.vmax * TOL))) mete('mira', `Caldo de ${es(cv, 0)} L/ha; el Registro indica ${d.vmax > 0 && d.vmin > 0 && d.vmax !== d.vmin ? `${es(d.vmin, 0)}–${es(d.vmax, 0)}` : es(d.vmax || d.vmin, 0)} L/ha.`);
    // Aplicaciones e intervalo, con lo que hay en este cuaderno
    // Se miran los 365 días anteriores, para no olvidar diciembre al llegar enero. Pasarse del máximo en el año es «mal»; pasarse solo contando 365 días es «mira», porque el máximo puede ir por campaña
    const ref = String(x.fecha || x.hoy), diasA = (f) => Math.round((new Date(ref) - new Date(f)) / 864e5), delAno = (y) => y.fecha.slice(0, 4) === ref.slice(0, 4);
    const pre = (x.previos || []).filter((y) => y.fecha && (!x.fecha || y.fecha <= x.fecha) && (delAno(y) || diasA(y.fecha) < 365)), mis = pre.filter((y) => sq(y.reg) === sq(p.reg)), na = maxAplic(d.aplic), ni = minInter(d.intervalo), k = mis.filter(delAno).length + 1, k365 = mis.length + 1;
    if (na != null && k <= na && k365 > na) mete('mira', `Con esta, ${k365} ${x.receta ? 'recetas' : 'aplicaciones'} en los últimos 365 días en esta finca y cultivo (${k} este año); máximo ${na}. Mira en la etiqueta si el máximo va por año o por campaña.`);
    else if (na != null) mete(k > na ? 'mal' : 'ok', x.receta ? `Con esta, ${k} ${k === 1 ? 'receta' : 'recetas'} este año en esta finca y cultivo; máximo ${na} ${na === 1 ? 'aplicación' : 'aplicaciones'}.` : `Aplicación ${k} de ${na} este año en esta finca y cultivo.`);
    else if (String(d.aplic || '').trim()) mete('mira', `Aplicaciones, según el Registro: ${d.aplic}. Llevas ${k} con esta${k365 > k ? ` este año y ${k365} en los últimos 365 días` : ''}.`);
    if (mis.length && x.fecha) { const ult = mis.map((y) => y.fecha).sort().pop(), dd = Math.round((new Date(x.fecha) - new Date(ult)) / 864e5); if (ni) mete(dd < ni ? 'mal' : 'ok', `${dd} días desde la anterior (${f2(ult)}); mínimo ${ni}.`); else if (/\d/.test(d.intervalo || '')) mete('mira', `Intervalo, según el Registro: ${d.intervalo}. Van ${dd} días desde el ${f2(ult)}.`); }
    const ms = p.sustancias.map((s) => sq(s[0])).filter(Boolean), otros = [...new Set(pre.filter((y) => sq(y.reg) !== sq(p.reg) && (producto(y.reg) ? producto(y.reg).sustancias.some((s) => s[0] && ms.includes(sq(s[0]))) : mismaMa(y.ma, ms))).map((y) => `${y.nombre} (${f2(y.fecha)})`))];
    if (otros.length) mete('mira', `Misma materia activa en los últimos 365 días aquí: ${otros.join(', ')}. Mira si cuentan juntas.`);
  } else mete('mira', 'No he podido leer las condiciones y el nº de aplicaciones.');
  // Plazo de seguridad
  const pr = plazoDias(u.plazo), pm = plazoDias(x.plazo);
  if (pr != null && pr > 0 && x.plazo != null) { if (pm != null && pm >= pr) mete('ok', `Plazo de seguridad: ${pr} días${pm > pr ? `; tienes puesto ${pm}` : ''}.`); else mete('mal', `Plazo de seguridad: el Registro pide ${pr} días y tienes ${String(x.plazo).trim() || 'sin poner'}.`); }
  else if (pr == null) mete(/^(np|no procede)$/i.test(u.plazo) ? 'ok' : 'mira', `Plazo de seguridad, según el Registro: ${u.plazo || 'vacío'}.`);
  return o;
}
/* Para el buscador de Asesor: los datos tal cual y la clave con la que se guarda un uso */
const claveDe = (u) => `${U.cultivos[u[0]][1].trim()} · ${U.plagas[u[1]][1].trim()} (${dosisTxt(u)})`;
raiz.GAIA = { datos: () => ({ P, U, M }), clave: claveDe, cargar, notaDe, listo, meta: () => M, producto, materia, conMateria, completaMa, buscar, exacto, usosPara, detalle, revisar, plazoDias, cultivos, sq, f2, topeHa, maxAplic, minInter, unidad, ficha: (p) => `https://servicio.mapa.gob.es/regfiweb/Productos/DetalleProducto/${encodeURIComponent(p.id)}`, pdf: (p) => `https://servicio.mapa.gob.es/regfiweb/Productos/ExportFichaProductoPdfGet?idProducto=${encodeURIComponent(p.id)}` };
})(typeof window !== 'undefined' ? window : globalThis);
