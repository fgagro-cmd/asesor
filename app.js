'use strict';
/* Asesor · FG Agro — visitas de campo, recomendaciones de tratamiento y planes y cobros de los clientes de asesoría.
   Une las apps Visitas, Generador de tratamientos y Clientes. Todo se guarda en el aparato (IndexedDB) y funciona
   sin conexión; clientes, fincas y cultivos salen de los maestros de Drive. Desde la 1.2.0 la hoja «Asesor» es la
   copia común de todos los aparatos (móvil, tablet y ordenador): cada uno la baja, la junta con lo suyo y la sube. */

const APP_VERSION = '2.8.1';

/* ---------- Utilidades ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, min = 2, max = 2) => Number(n).toLocaleString('es-ES', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: 'always' });
const eur = (n) => nf(n) + ' €';
const eur0 = (n) => nf(n, 0, 0) + ' €';
const uid = (p) => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const N = (s) => MX.norm(s);
const hoy = () => AL.hoyISO();
const HOYM = () => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; };
const MESP = () => AL.mesPlanes(hoy()); // mes de los planes de abonado: desde el día 20, el siguiente
const fF = (t) => AL.fmtFecha(t);
const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
function parseNum(s) {
  s = String(s ?? '').trim().replace(/\s/g, '').replace(/€/g, '');
  if (!s) return NaN;
  const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c > -1 && d > -1) s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (c > -1) s = s.replace(',', '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : NaN;
}
function mesLargo(ym) {
  const [y, m] = ym.split('-').map(Number);
  const s = new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function haceTxt(iso) {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return 'hace ' + min + ' min';
  if (min < 1440) return 'hace ' + Math.round(min / 60) + ' h';
  return new Date(iso).toLocaleDateString('es-ES');
}
function descargar(nombre, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
function cargarScript(src) {
  return new Promise((res, rej) => {
    if ($(`script[src="${src}"]`)) return res();
    const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('No se pudo cargar ' + src));
    document.head.appendChild(s);
  });
}

/* ---------- Almacenamiento (IndexedDB) ---------- */
let dbp;
function idb() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('asesor', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('fotos', { keyPath: 'k' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function dbOp(store, modo, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction(store, modo); const q = fn(t.objectStore(store));
    t.oncomplete = () => res(q ? q.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('cancelado'));
  });
}
const dbGet = (k) => dbOp('kv', 'readonly', (s) => s.get(k));
const dbSet = (k, v) => dbOp('kv', 'readwrite', (s) => s.put(v, k));
const dbDel = (k) => dbOp('kv', 'readwrite', (s) => s.delete(k));
const fotoPut = (f) => dbOp('fotos', 'readwrite', (s) => s.put(f));
const fotoGet = (k) => dbOp('fotos', 'readonly', (s) => s.get(k));
const fotoDel = (k) => dbOp('fotos', 'readwrite', (s) => s.delete(k));
const fotoTodas = () => dbOp('fotos', 'readonly', (s) => s.getAll());

/* ---------- Estado ---------- */
let state = AL.vacio();
let saveChain = Promise.resolve();
/* Última versión sellada: al guardar, los registros que han cambiado desde ella llevan la hora del cambio */
let prevSnap = null;
function persist() {
  AL.cerrarSolas(state, hoy()); // tareas de Organización que se cierran solas (visita hecha, seguimiento hecho, plan enviado)
  if (prevSnap) AL.sellar(prevSnap, state, Date.now());
  prevSnap = structuredClone(state);
  const copia = state;
  saveChain = saveChain.then(() => dbSet('state', copia)).catch((e) => toast('No se pudo guardar en el móvil: ' + (e && e.message || e), true));
  markDirty();
  return saveChain;
}
function commit(fn, { render = true } = {}) {
  const c = structuredClone(state);
  try { fn(c); } catch (e) { console.error(e); toast(e.message || String(e), true); return false; }
  state = c; persist();
  if (render) renderAll();
  return true;
}

/* ---------- Avisos, hojas y botones ---------- */
let toastTimer;
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, err ? 4500 : 2200);
}
const sheetRoot = $('#sheetRoot');
let sheetOpen = false, sheetFn = null;
function openSheet(title, html, redraw = null) {
  if (!sheetOpen) history.pushState({ sheet: true }, '');
  sheetOpen = true; sheetFn = redraw;
  sheetRoot.innerHTML = `<div class="scrim"></div><section class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><h2>${esc(title)}</h2><button class="x" aria-label="Cerrar">✕</button></header><div class="sheet-body">${html}</div></section>`;
  $('.scrim', sheetRoot).onclick = closeSheet;
  $('.x', sheetRoot).onclick = closeSheet;
  return $('.sheet-body', sheetRoot);
}
function closeSheet() {
  if (!sheetOpen) return;
  sheetOpen = false; sheetFn = null; sheetRoot.innerHTML = '';
  if (history.state && history.state.sheet) history.back();
}
const reopen = (fn) => { closeSheet(); setTimeout(fn, 40); };
window.addEventListener('popstate', () => { if (sheetOpen) { sheetOpen = false; sheetFn = null; sheetRoot.innerHTML = ''; } });
/* Vuelve a pintar la hoja abierta (tras un cambio) conservando el desplazamiento */
function redrawSheet() {
  if (!sheetOpen && partida()) { if (!escribiendo()) pintarDetalle(); return; }
  if (!sheetOpen || !sheetFn) return;
  const b = $('.sheet-body', sheetRoot); const y = b ? b.scrollTop : 0;
  sheetFn();
  const b2 = $('.sheet-body', sheetRoot); if (b2) b2.scrollTop = y;
}
function armDelete(btn, action, label) {
  let armed = false, timer; label = label || btn.textContent;
  btn.onclick = () => {
    if (!armed) { armed = true; btn.classList.add('armed'); btn.textContent = 'Pulsa otra vez para confirmar'; timer = setTimeout(() => { armed = false; btn.classList.remove('armed'); btn.textContent = label; }, 3500); }
    else { clearTimeout(timer); action(); }
  };
}
const opt = (v, t, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(t)}</option>`;

/* ---------- Maestros compartidos ----------
   Se leen del servicio privado (Apps Script de «Maestro de clientes», Drive › Apps › Maestros) y se guardan en el
   móvil. Asesor solo lee y pide altas (clientes, fincas y cultivos nuevos entran con Revisar = Sí). */
let mx = { url: '', clave: '', data: null, fecha: null, lastFetch: null, lastError: '', apagado: false };
let IX = null, mxRunning = false;
const mxOn = () => !!(mx.url && mx.clave);
async function postScript(url, clave, accion, extra = {}, ms = 45000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    // Sin cabeceras propias: petición simple (text/plain), Google no exige comprobación previa.
    const res = await fetch(url, { method: 'POST', body: JSON.stringify({ accion, clave, ...extra }), signal: ctrl.signal });
    const txt = await res.text();
    try { return JSON.parse(txt); } catch (_) { throw new Error('La dirección no responde como el script (revisa que esté publicado para «Cualquier usuario»)'); }
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('Tiempo de espera agotado');
    if (e instanceof TypeError) throw new Error('Sin conexión con Google');
    throw e;
  } finally { clearTimeout(t); }
}
const callMx = (accion, extra) => postScript(mx.url, mx.clave, accion, extra);
const mxErr = (r, def) => (r.error === 'clave' ? 'La clave de los maestros no coincide con la del script' : (r.error || def));
function saveMx() { dbSet('mx', mx).catch(() => {}); }

function pedirAlta(c, tipo, ref, datos) {
  if (c.mxPend.some((p) => p.tipo === tipo && p.ref === ref)) { c.mxPend = c.mxPend.map((p) => (p.tipo === tipo && p.ref === ref ? { ...p, datos } : p)); return; }
  c.mxPend.push({ k: uid('a'), tipo, ref, datos });
}
/* Envía la cola de altas. Las fincas esperan a que su cliente tenga ID del maestro. */
async function procesarAltas() {
  for (const a of [...state.mxPend]) {
    let datos = a.datos;
    if (a.tipo === 'finca' || a.tipo === 'cultivo') {
      const f = a.tipo === 'finca' ? state.fincasNuevas.find((x) => x.id === a.ref) : null;
      const cliId = f ? f.cli : (a.datos.cli || null);
      const cl = cliId ? AL.cliente(state, cliId) : null;
      const cMid = a.tipo === 'cultivo' ? a.datos.clienteId : (cl && cl.mid);
      if (a.tipo === 'finca' && !f) { commit((c) => { c.mxPend = c.mxPend.filter((x) => x.k !== a.k); }, { render: false }); continue; }
      if (!cMid) continue; // aún sin cliente en el maestro
      datos = a.tipo === 'finca'
        ? { nombre: f.nombre, clienteId: cMid, clienteNombre: cl ? cl.nombre : '', propia: false, cultivos: f.cultivos || [] }
        : { nombre: a.datos.nombre, clienteId: cMid, clienteNombre: a.datos.clienteNombre || '', cultivos: a.datos.cultivos || [] };
    }
    const r = await callMx('alta', { tipo: a.tipo === 'cultivo' ? 'finca' : a.tipo, datos, app: 'Asesor' });
    if (!r.ok) throw new Error(mxErr(r, 'No se pudo dar de alta en el maestro'));
    commit((c) => {
      c.mxPend = c.mxPend.filter((x) => x.k !== a.k);
      if (a.tipo === 'cliente') {
        const cl = c.clientes.find((x) => x.id === a.ref);
        const otro = c.clientes.find((x) => x.mid === r.id && x.id !== a.ref);
        if (cl) { if (otro) AL.unirCliente(c, cl.id, otro.id); else cl.mid = r.id; }
      } else if (a.tipo === 'finca') {
        const f = c.fincasNuevas.find((x) => x.id === a.ref);
        AL.cambiarFinca(c, a.ref, r.id, f ? f.nombre : '');
      }
    }, { render: false });
  }
}
async function refreshMx({ auto = false, manual = false } = {}) {
  if (!mxOn() || mxRunning) return;
  if (!navigator.onLine) { if (manual) toast('Sin conexión: los maestros se actualizarán al volver', true); return; }
  if (auto && !state.mxPend.length && mx.lastFetch && Date.now() - new Date(mx.lastFetch).getTime() < 30 * 60000) return;
  mxRunning = true; renderStatus();
  try {
    await procesarAltas();
    const r = await callMx('leer');
    if (!r.ok) throw new Error(mxErr(r, 'No se pudieron leer los maestros'));
    mx.data = { clientes: r.clientes || [], fincas: r.fincas || [], productos: r.productos || [] };
    mx.fecha = r.fecha || null; mx.lastFetch = new Date().toISOString(); mx.lastError = '';
    IX = MX.indexar(mx.data); saveMx();
    const prueba = structuredClone(state);
    const res = AL.aplicarMaestros(prueba, IX, uid);
    if (JSON.stringify(prueba) !== JSON.stringify(state)) { state = prueba; persist(); }
    tomarFoto();
    if (manual) toast(res.nuevos ? 'Maestros leídos · ' + plural(res.nuevos, 'cliente nuevo', 'clientes nuevos') + ' de asesoría' : 'Maestros al día');
  } catch (e) { mx.lastError = e.message || String(e); saveMx(); if (manual) toast(mx.lastError, true); }
  finally { mxRunning = false; (partida() ? renderSoon : renderAll)(); redrawSheet(); }
}
function mxStatusText() {
  if (!mxOn()) return '';
  const pend = state.mxPend.length ? ' · ' + plural(state.mxPend.length, 'alta pendiente', 'altas pendientes') : '';
  if (mxRunning) return 'Leyendo los maestros…';
  if (mx.lastError) return 'Maestros: ' + mx.lastError + pend;
  if (!mx.data) return 'Maestros: todavía sin leer' + pend;
  return 'Maestros: ' + mx.data.clientes.length + ' clientes y ' + mx.data.fincas.length + ' fincas · leídos ' + haceTxt(mx.lastFetch) + pend;
}

/* ---------- Planes de abonado: marca «Enviado» con los informes generados ----------
   Lee del script de la hoja «Planes de abonado» qué informes mensuales se han generado (acción «enviados»).
   Si un cliente (enlazado al maestro) tiene generados tantos planes como tiene contratados ese mes, pasa a «Enviado».
   Nunca quita una marca puesta a mano. */
let pa = { url: '', clave: '', lastFetch: null, lastError: '', ultimos: 0, apagado: false };
let paRunning = false;
const paOn = () => !!(pa.url && pa.clave);
function savePa() { dbSet('planesAbonado', pa).catch(() => {}); }
/* 1.5.1: un mes pasa a «Enviado» si están generados tantos planes como tiene contratados el cliente aquí
   o, si en Planes de abonado tiene otro número de planes en esa campaña, todos los suyos de allí.
   Devuelve { n: meses marcados, parciales: [{ cli, y, m, hechos, total }] } para avisar de los incompletos. */
function aplicarEnviados(s, lista, planesPa) {
  const cuenta = {}; // año|mes|mid -> planes distintos generados
  for (const e of lista) { if (!e.mxCli) continue; const k = `${e.anio}|${e.mes}|${e.mxCli}`; (cuenta[k] = cuenta[k] || new Set()).add(e.plan); }
  // planes que tiene el cliente en Planes de abonado ese mes (1.5.2: sin los de baja desde ese mes)
  const enPa = (y, m, mid) => {
    const ym = `${y}-${String(m + 1).padStart(2, '0')}`, set = new Set();
    for (const p of planesPa || []) if (p.mxCli === mid && (p.campanas || []).map(String).includes(String(y)) && !(p.baja && ym >= p.baja)) set.add(p.plan);
    return set.size;
  };
  let n = 0; const parciales = [];
  for (const [y, tabla] of Object.entries(s.años || {})) {
    for (const [cid, r] of Object.entries(tabla)) {
      const c = s.clientes.find((x) => x.id === cid);
      if (!c || !c.mid || !(r.planes > 0)) continue;
      for (let m = 0; m < 12; m++) {
        const tienePa = enPa(y, m, c.mid);
        const hechos = cuenta[`${y}|${m}|${c.mid}`];
        if (!hechos || (r.env[m] || 'N') !== 'N') continue;
        if (hechos.size >= r.planes || (tienePa && hechos.size >= tienePa)) { r.env[m] = 'E'; n++; }
        else parciales.push({ cid: c.id, cli: c.nombre, y: Number(y), m, hechos: hechos.size, total: Math.max(r.planes, tienePa) });
      }
    }
  }
  return { n, parciales };
}
/* Planes ya generados de los clientes a medias en un mes (para contarlos como en la Vista única) */
const hechosPa = (y, m) => (cid) => { const x = (paOn() && pa.parciales || []).find((p) => p.cid === cid && p.y === y && p.m === m); return x ? x.hechos : 0; };
const statsPl = (y, m) => AL.statsPlanes(state, y, m, hechosPa(y, m));
async function refreshPlanes({ auto = false, manual = false } = {}) {
  if (!paOn() || paRunning) return;
  if (!navigator.onLine) { if (manual) toast('Sin conexión', true); return; }
  // 1.5.1: antes solo cada 30 minutos; ahora cada 3 (al abrir, al volver a la app y mientras está a la vista)
  if (auto && pa.lastFetch && Date.now() - new Date(pa.lastFetch).getTime() < 3 * 60000) return;
  paRunning = true;
  try {
    const r = await postScript(pa.url, pa.clave, 'enviados');
    if (!r.ok) throw new Error(r.error === 'clave' ? 'La clave de Planes de abonado no coincide' : r.error === 'acción desconocida' ? 'Falta actualizar el script de la hoja «Planes de abonado» (nueva implementación)' : (r.error || 'No se pudo leer Planes de abonado'));
    // Primero se prueba sobre una copia: solo se guarda (y se sube a la hoja) si hay algo que marcar
    const res = aplicarEnviados(structuredClone(state), r.enviados || [], r.planes || []);
    if (res.n) commit((c) => { aplicarEnviados(c, r.enviados || [], r.planes || []); }, { render: false });
    const n = res.n, antesPar = JSON.stringify(pa.parciales);
    pa = { ...pa, lastFetch: new Date().toISOString(), lastError: '', ultimos: n, parciales: res.parciales.sort((a, b) => b.y - a.y || b.m - a.m).slice(0, 60) }; savePa();
    if (n || JSON.stringify(pa.parciales) !== antesPar) (partida() ? renderSoon : renderAll)();
    if (manual) toast(n ? plural(n, 'mes marcado', 'meses marcados') + ' como enviado' : 'Nada nuevo que marcar');
  } catch (e) { pa = { ...pa, lastError: e.message || String(e) }; savePa(); if (manual) toast(pa.lastError, true); }
  finally { paRunning = false; redrawSheet(); }
}
function drawPa(box) {
  if (paOn()) {
    const par = (pa.parciales || []).slice().sort((a, b) => b.y - a.y || b.m - a.m);
    box.innerHTML = `<p class="small">${pa.lastError ? esc(pa.lastError) : pa.lastFetch ? 'Comprobado ' + esc(haceTxt(pa.lastFetch)) + (pa.ultimos ? ' · ' + plural(pa.ultimos, 'mes marcado', 'meses marcados') : '') : 'Aún sin comprobar'}. Cuando un cliente tiene generados todos sus planes del mes, se marca «Enviado» solo (al abrir la app, al volver a ella y cada 3 minutos con la app a la vista).</p>
      ${par.length ? `<p class="small"><b>A medias</b> (no cuentan como enviados hasta tener todos):<br>${par.slice(0, 10).map((x) => `${esc(x.cli)} · ${esc(AL.MC[x.m])} ${x.y}: ${x.hechos} de ${x.total}`).join('<br>')}</p>` : ''}
      <div class="actions two"><button class="btn primary" id="paNow">Comprobar ahora</button><button class="btn" id="paOff">Desconectar</button></div>`;
    $('#paNow', box).onclick = () => refreshPlanes({ manual: true });
    $('#paOff', box).onclick = () => { if (!confirm('¿Desconectar Planes de abonado en este aparato? Las marcas ya puestas se quedan.')) return; pa = { ...pa, url: '', clave: '', lastError: '', apagado: true }; savePa(); drawPa(box); };
  } else {
    box.innerHTML = `<p class="small">Con la dirección y la clave del script de la hoja «Planes de abonado» (Drive › Apps › Planes de abonado), los meses con todos los informes generados se marcan solos como «Enviado». Los clientes tienen que estar enlazados con el maestro, aquí y en Planes de abonado.</p>
      <label class="fld"><span>Dirección del script (termina en /exec)</span><input id="paU" type="url" value="${esc(pa.url)}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
      <label class="fld"><span>Clave</span><input id="paK" type="password" value="${esc(pa.clave)}" autocomplete="off"></label>
      <div class="actions"><button class="btn primary" id="paOn">Probar y conectar</button></div>`;
    $('#paOn', box).onclick = async () => {
      const url = $('#paU', box).value.trim(), clave = $('#paK', box).value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/\s]+\/exec\/?$/.test(url)) return toast('La dirección debe ser la del script y terminar en /exec', true);
      if (!clave) return toast('Escribe la clave', true);
      try {
        const r = await postScript(url, clave, 'ping');
        if (!r.ok) throw new Error(r.error === 'clave' ? 'La clave no coincide con la del script' : (r.error || 'El script no responde'));
        pa = { ...pa, url, clave, lastError: '', lastFetch: null, apagado: false }; savePa(); guardarConex(); toast('Planes de abonado conectado');
        await refreshPlanes({ manual: true });
      } catch (e) { toast(e.message || 'No se pudo conectar', true); }
    };
  }
}

/* ---------- Hoja «Asesor»: copia común de todos los aparatos, y fotos ----------
   1. Baja la copia de la hoja y la junta con lo de este aparato (en cada registro gana el cambio más reciente).
   2. Sube las fotos pendientes.
   3. Si este aparato tiene algo que la hoja no, sube la copia juntada (solo si nadie la ha cambiado entretanto;
      si la cambió otro aparato, vuelve a juntar y lo intenta otra vez). */
let sync = { url: '', clave: '', enabled: false, dirty: false, lastOk: null, lastPull: null, lastError: '', rev: 0 };
let syncRunning = false, syncTimer = null, syncRetry = null, syncRev = 0, fotosPend = 0, fotosRunning = false;
let ultimoRemoto = null; // huella de la última copia vista en la hoja
/* Calendario «Asesor»: tras actualizar, se manda una vez aunque no haya cambios para llenar el calendario */
const CAL_VER = '1';
let calPend = true;
const syncOn = () => !!(sync.enabled && sync.url && sync.clave);
const callSync = (accion, extra, ms) => postScript(sync.url, sync.clave, accion, extra, ms);
function saveSync() { dbSet('sync', sync).catch(() => {}); }
function errSync(r, def) {
  if (r.error === 'clave') return 'La clave no coincide con la del script';
  if (r.error === 'accion desconocida') return 'Falta actualizar el script de la hoja «Asesor» (nueva implementación, ver README)';
  return r.error || def || 'Error del receptor';
}
function markDirty() {
  if (!syncOn()) return;
  sync.dirty = true; syncRev++; saveSync(); renderStatus();
  clearTimeout(syncTimer); syncTimer = setTimeout(() => runSync(), 2500);
}
/* Conexiones compartidas (maestros y Planes de abonado): viajan en la copia para no tener que escribirlas en cada aparato */
function guardarConex() {
  const c = state.conex || {};
  const n = {
    mx: mxOn() ? { url: mx.url, clave: mx.clave } : (c.mx || null),
    pa: paOn() ? { url: pa.url, clave: pa.clave } : (c.pa || null),
  };
  if (JSON.stringify(n) !== JSON.stringify({ mx: c.mx || null, pa: c.pa || null })) commit((s) => { s.conex = n; }, { render: false });
}
function aplicarConex() {
  const c = state.conex || {};
  if (!mxOn() && !mx.apagado && c.mx && c.mx.url && c.mx.clave) { mx = { ...mx, url: c.mx.url, clave: c.mx.clave, lastError: '' }; saveMx(); setTimeout(() => refreshMx({}), 100); }
  if (!paOn() && !pa.apagado && c.pa && c.pa.url && c.pa.clave) { pa = { ...pa, url: c.pa.url, clave: c.pa.clave, lastError: '' }; savePa(); setTimeout(() => refreshPlanes({}), 300); }
}
/* Pinta otra vez la vista sin estropear lo que se esté escribiendo en ella (las hojas abiertas no se tocan) */
let renderPend = false;
const escribiendo = () => { const a = document.activeElement; return !!(a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName) && $('#view').contains(a)); };
function renderSoon() { if (escribiendo()) { renderPend = true; return; } renderPend = false; renderAll(); }
document.addEventListener('focusout', () => { if (renderPend) setTimeout(() => { if (renderPend && !escribiendo()) { renderPend = false; renderAll(); } }, 60); });
/* Junta la copia de la hoja (texto JSON) con la de este aparato. Devuelve cuántos registros han cambiado aquí. */
function recibir(texto) {
  if (!texto) { ultimoRemoto = null; return 0; }
  let r;
  try { r = JSON.parse(texto); } catch (_) { throw new Error('La copia de la hoja está dañada'); }
  if (!AL.valido(r)) throw new Error('La copia de la hoja no es válida');
  r = AL.migrar(r);
  let nuevo, n;
  if (AL.virgen(state) && !AL.virgen(r)) {
    // Aparato recién instalado: se queda con lo de la hoja tal cual
    nuevo = structuredClone(r); AL.prepararSellos(nuevo, 0); n = 1;
  } else { const f = AL.fusionar(state, r); nuevo = AL.migrar(f.st); n = f.nL; }
  ultimoRemoto = AL.huella(r);
  // 2.3.1: un aparato que ya tenía clientes del maestro los trae con otro identificador; se unen aquí mismo para que
  // no salgan repetidos ni suban así a la hoja. Después se leen los maestros para dejar el nombre al día.
  const junto = structuredClone(nuevo), { unidos } = AL.unirRepetidos(junto);
  if (unidos) { AL.sellar(nuevo, junto, Date.now()); nuevo = junto; n += unidos; setTimeout(() => refreshMx({}), 100); }
  if (AL.huella(nuevo) !== AL.huella(state)) {
    state = nuevo; prevSnap = structuredClone(state);
    const copia = state;
    saveChain = saveChain.then(() => dbSet('state', copia)).catch((e) => toast('No se pudo guardar en este aparato: ' + (e && e.message || e), true));
    IX = mx.data ? MX.indexar(mx.data) : IX;
    aplicarConex();
    if (n) renderSoon();
  }
  return n;
}
async function runSync() {
  if (!syncOn() || syncRunning) return;
  if (!navigator.onLine) { renderStatus(); return; }
  syncRunning = true; renderStatus();
  try {
    const b = await callSync('bajar', {}, 45000);
    if (!b.ok) throw new Error(errSync(b, 'No se pudo leer la hoja'));
    let base = Number(b.rev) || 0;
    const n = recibir(b.estado);
    if (n && sync.lastPull) toast(plural(n, 'cambio recibido', 'cambios recibidos') + ' de tus otros aparatos');
    sync.lastPull = new Date().toISOString();
    await subirFotos();
    if (sync.calVer === CAL_VER) calPend = false;
    for (let i = 0; i < 4 && (AL.huella(state) !== ultimoRemoto || calPend); i++) {
      const env = state;
      const p = await callSync('subir', { base, tablas: AL.tablas(env, IX, hoy()), estado: JSON.stringify(env), version: APP_VERSION, cal: AL.tareasCalendario(env) }, 90000);
      if (p.ok) {
        base = Number(p.rev) || base + 1; ultimoRemoto = AL.huella(env); sync.lastOk = new Date().toISOString(); calPend = false;
        sync.cal = p.calendario || { viejo: true };
        sync.calVer = p.calendario && p.calendario.ok ? CAL_VER : '';
        continue;
      }
      if (p.conflicto) { recibir(p.estado); base = Number(p.rev) || 0; continue; }
      throw new Error(errSync(p, 'No se pudo enviar a la hoja'));
    }
    sync.rev = base; sync.lastError = '';
    sync.dirty = AL.huella(state) !== ultimoRemoto;
  } catch (e) {
    sync.lastError = e.message || String(e); sync.dirty = true;
    clearTimeout(syncRetry); syncRetry = setTimeout(() => runSync(), 60000);
  } finally {
    syncRunning = false; saveSync(); renderStatus();
    if (sync.dirty && !sync.lastError) { clearTimeout(syncTimer); syncTimer = setTimeout(() => runSync(), 800); }
    if (!sync.lastError) RG.completar();
    CUI.refrescar({ auto: true }); // cuadernos de campo de los clientes: van aparte, en su propia hoja
  }
}
async function contarFotos() { try { fotosPend = (await fotoTodas()).length; } catch (_) { fotosPend = 0; } renderStatus(); }
/* Las fotos se guardan en el móvil y se suben una a una a la carpeta «Fotos de visitas» de Drive. */
async function subirFotos() {
  if (!syncOn() || fotosRunning || !navigator.onLine) return;
  fotosRunning = true;
  try {
    const fotos = await fotoTodas();
    for (const f of fotos) {
      const v = state.visitas.find((x) => x.id === f.vid);
      if (!v) { await fotoDel(f.k); continue; }
      const cl = AL.cliente(state, v.cli);
      const r = await callSync('foto', { k: f.k, mime: f.mime, base64: f.base64, nombre: (v.fecha || '') + ' ' + (v.finNom || '') + ' ' + f.k.slice(-4) + '.jpg', cliente: cl ? cl.nombre : '' }, 90000);
      if (!r.ok) throw new Error(r.error === 'clave' ? 'La clave no coincide con la del script' : (r.error || 'No se pudo subir una foto'));
      commit((c) => { const vv = c.visitas.find((x) => x.id === f.vid); if (vv) vv.fotos = vv.fotos.map((x) => (x.k === f.k ? { k: x.k, url: r.url } : x)); }, { render: false });
      await fotoDel(f.k);
    }
  } finally { fotosRunning = false; await contarFotos(); }
}
function syncStatusText() {
  if (!syncOn()) return '';
  const fp = fotosPend ? ' · ' + plural(fotosPend, 'foto por subir', 'fotos por subir') : '';
  if (syncRunning) return '☁ Juntando con la hoja «Asesor»…' + fp;
  if (sync.lastError) return '☁ Sin juntar: ' + sync.lastError + fp;
  if (!navigator.onLine) return (sync.dirty ? '☁ Cambios pendientes de enviar (sin conexión)' : '☁ Sin conexión') + fp;
  if (sync.dirty) return '☁ Pendiente de enviar…' + fp;
  return '☁ Al día con tus aparatos · ' + haceTxt(sync.lastPull || sync.lastOk) + fp;
}
function renderStatus() {
  const a = $('#syncStatus'); if (a) { a.textContent = syncStatusText(); a.hidden = !syncOn(); }
  const b = $('#mxStatus'); if (b) { b.textContent = mxStatusText(); b.hidden = !mxOn() || !(mx.lastError || mxRunning || !mx.data || state.mxPend.length); }
  const c = $('#syncLine'); if (c) c.textContent = syncStatusText();
  const d = $('#mxLine'); if (d) d.textContent = mxStatusText() || 'Sin conectar';
  const e = $('#calLine'); if (e) e.textContent = calStatusText();
}
function calStatusText() {
  const c = sync.cal;
  if (!c) return '📅 Calendario «Asesor»: se enviará en la próxima vez que se junte';
  if (c.viejo) return '📅 Calendario «Asesor»: falta actualizar el script de la hoja (ver README: «Calendario»)';
  if (c.ok) return `📅 Calendario «Asesor» al día · ${plural(c.eventos, 'tarea con semana', 'tareas con semana')}`;
  return /permiso|permission|authoriz|autoriz|scope|access/i.test(c.error || '') ? '📅 Calendario «Asesor»: falta dar el permiso de Calendar en el script (ver README)' : '📅 Calendario «Asesor»: no se pudo · ' + (c.error || 'error del script');
}

/* ---------- Pestañas ---------- */
const ui = { tab: 'resumen', cultC: '', cultV: '', oCli: 'todos', oTipo: 'Todos', oPrio: 'Todas', oSem: 'todas', vSeg: 'toca', vTodas: false, cSeg: 'fichas', year: HOYM().y, month: HOYM().m, mesTocado: false, cobFiltro: 'todos', punFiltro: 'todos', qT: '', qC: '', qV: '', qP: '', pVista: 'activas', cultP: '', sanSeg: 'plagas', fSel: '', fSeg: '', fClave: 'hoy' };
const nomCli = (id) => { const c = AL.cliente(state, id); return c ? c.nombre : '(sin cliente)'; };
const fincasEst = () => AL.fincasEstado(state, IX, hoy());

/* Copia de seguridad en archivo (Ajustes y aviso de 15 días). En móvil y tablet se comparte (Drive), en el ordenador se descarga. */
async function guardarCopiaArchivo() {
  const nombre = 'copia-asesor-' + hoy() + '.json';
  const texto = JSON.stringify({ app: 'asesor', version: APP_VERSION, fecha: new Date().toISOString(), estado: state });
  const blob = new Blob([texto], { type: 'application/json' });
  let compartida = false;
  try {
    const file = new File([texto], nombre, { type: 'application/json' });
    const tactil = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    if (tactil && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Copia Asesor' }); compartida = true; }
    else descargar(nombre, blob);
  } catch (e) {
    if (e && e.name === 'AbortError') return false;
    descargar(nombre, blob);
  }
  commit((s) => { s.ajustes.ultimaCopia = new Date().toISOString(); }, { render: false });
  toast(compartida ? 'Copia guardada' : 'Copia descargada: guárdala en Drive › Apps › Copia de seguridad');
  return true;
}

/* ---------- Aviso de copia de seguridad (desde 1.4.1) ----------
   Si la última copia en fichero tiene 15 días o más (o no hay ninguna), sale un aviso arriba con «Guardar copia».
   «Mañana» lo aparca hasta el día siguiente en este aparato. Va fuera de #view para que no se borre al repintar una pestaña. */
const COPIA_DIAS = 15, COPIA_POSPONER = 'asesor-avisoCopia';
function diasDesdeCopia() {
  const f = (state.ajustes || {}).ultimaCopia;
  if (!f) return null;
  const t = new Date(f).getTime();
  return isNaN(t) ? null : Math.max(0, Math.floor((Date.now() - t) / 864e5));
}
function pintarAvisoCopia() {
  const box = document.getElementById('avisoCopiaBox');
  if (!box) return;
  let ver = false, d = null;
  try {
    if (state && !(AL.virgen(state))) {
      d = diasDesdeCopia();
      let hasta = 0; try { hasta = Number(localStorage.getItem(COPIA_POSPONER)) || 0; } catch (_) {}
      ver = (d === null || d >= COPIA_DIAS) && Date.now() >= hasta;
    }
  } catch (_) { ver = false; }
  if (!ver) { box.innerHTML = ''; return; }
  const txt = d === null ? 'Aún no has guardado ninguna copia de seguridad en fichero.' : `Tu última copia de seguridad es de hace ${d} días.`;
  box.innerHTML = `<div class="aviso-copia" role="status"><div class="aviso-copia-txt"><b>🛟 ${txt}</b><span>Guárdala en Drive › Apps › Copia de seguridad.</span></div><div class="aviso-copia-btns"><button class="btn primary" id="acGuardar">Guardar copia</button><button class="btn" id="acLuego">Mañana</button></div></div>`;
  document.getElementById('acGuardar').onclick = async () => { await guardarCopiaArchivo(); pintarAvisoCopia(); };
  document.getElementById('acLuego').onclick = () => {
    const m = new Date(); m.setHours(24, 0, 0, 0);
    try { localStorage.setItem(COPIA_POSPONER, String(m.getTime())); } catch (_) {}
    pintarAvisoCopia();
  };
}

/* ---------- Ordenador: lista de clientes fija y ficha al lado (2.3.0) ----------
   Solo con ratón y desde 1100 px, en Clientes › Fichas, Planes y Cobros. En móvil y tablet la ficha sigue siendo una hoja. */
const mqPartida = window.matchMedia('(min-width: 1100px) and (hover: hover) and (pointer: fine)');
const partida = () => mqPartida.matches && ui.tab === 'clientes' && ui.cSeg !== 'punt' && state.clientes.length > 0;
mqPartida.addEventListener('change', () => renderSoon());
function marcarFicha(ver) {
  $$('#view .lista [data-ficha]').forEach((b) => {
    const fila = b.closest('.ccard, .prow, .row') || b, si = b.dataset.ficha === ui.fSel;
    fila.classList.toggle('sel', si); b.setAttribute('aria-current', si ? 'true' : 'false');
    if (si && ver) fila.scrollIntoView({ block: 'nearest' });
  });
}
function pintarDetalle(y = null) {
  const d = $('#view .detalle'); if (!d) return;
  if (!AL.cliente(state, ui.fSel)) { const b = $('#view .lista [data-ficha]'); ui.fSel = b ? b.dataset.ficha : ''; }
  const c = AL.cliente(state, ui.fSel);
  if (!c) { d.innerHTML = '<div class="empty">Elige un cliente de la lista.</div>'; return; }
  const top = y === null ? d.scrollTop : y;
  d.innerHTML = `<h2 class="det-nom">${esc(c.nombre)}</h2><div class="det-cuerpo">${fichaHTML(c)}</div>`;
  wireFicha($('.det-cuerpo', d), c);
  d.scrollTop = top;
}

function renderAll() {
  mesPorDefecto();
  const P = partida(), l0 = $('#view .lista-sc'), d0 = $('#view .detalle');
  const antes = { l: l0 ? l0.scrollTop : 0, d: d0 ? d0.scrollTop : 0, seg: ui.fSeg };
  document.body.classList.toggle('partida', P);
  const enSan = ['plagas', 'trat', 'tiempo', 'gaia'].includes(ui.tab); if (enSan) ui.sanSeg = ui.tab;
  $$('.tab').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === (enSan ? 'sanidad' : ui.tab) ? 'page' : 'false'));
  const head = $('#head'), view = $('#view'), fab = $('#fab');
  fab.hidden = false;
  if (ui.tab === 'resumen') { head.innerHTML = headResumen(); view.innerHTML = viewResumen(); fab.hidden = true; }
  else if (ui.tab === 'visitas') { head.innerHTML = headVisitas(); view.innerHTML = viewVisitas(); $('#fabLabel').textContent = 'Nueva visita'; }
  else if (ui.tab === 'plagas') { head.innerHTML = headPlagas(); view.innerHTML = segSanidad() + viewPlagas(); $('#fabLabel').textContent = 'Plaga'; }
  else if (ui.tab === 'trat') { head.innerHTML = headTrat(); view.innerHTML = segSanidad() + viewTrat(); $('#fabLabel').textContent = 'Nuevo tratamiento'; }
  else if (ui.tab === 'org') { head.innerHTML = headOrg(); view.innerHTML = viewOrg(); $('#fabLabel').textContent = 'Nueva tarea'; }
  else if (ui.tab === 'tiempo') { head.innerHTML = headTiempo(); view.innerHTML = segSanidad() + viewTiempo(); fab.hidden = true; }
  else if (ui.tab === 'gaia') { head.innerHTML = BG.head(); view.innerHTML = segSanidad() + BG.view(); fab.hidden = true; }
  else {
    const nuevo = ui.cSeg === 'fichas' ? 'Cliente' : ui.cSeg === 'punt' ? 'Trabajo puntual' : 'Cliente en ' + ui.year;
    head.innerHTML = headClientes();
    view.innerHTML = P ? `<div class="split"><div class="lista"><div class="lista-sc">${viewClientes()}</div><button class="btn primary lista-mas">+ ${esc(nuevo)}</button></div><section class="detalle" aria-label="Ficha del cliente"></section></div>` : viewClientes();
    $('#fabLabel').textContent = nuevo;
  }
  wireView();
  if (P) {
    fab.hidden = true;
    $('.lista-mas', view).onclick = () => fab.click();
    // Planes y Cobros: la ficha sigue el año de la lista; en Fichas, el actual
    const clave = ui.cSeg === 'fichas' ? 'hoy' : String(ui.year);
    if (clave !== ui.fClave) { ui.fClave = clave; fichaY = clave === 'hoy' ? null : ui.year; }
    pintarDetalle(antes.d); marcarFicha(false);
    if (antes.seg === ui.cSeg) $('.lista-sc', view).scrollTop = antes.l; else marcarFicha(true);
    ui.fSeg = ui.cSeg;
  }
  if (enSan) wirePlagas($('#view'));
  if (ui.tab === 'gaia') BG.wire($('#view'));
  if (ui.tab === 'resumen') pintarGraficos();
  renderStatus();
  const nToca = fincasEst().filter((x) => x.e.toca).length, nSeg = AL.seguimientos(state).filter((v) => v.seg && v.seg < hoy()).length;
  const bv = $('#badgeVis'); bv.textContent = nSeg || ''; bv.hidden = !nSeg;
  const nOrg = state.tareas.filter((t) => AL.grupoSemana(t, hoy()) <= 0 && t.limite).length, nVenc = state.tareas.filter((t) => AL.vencida(t, hoy())).length;
  const bo = $('#badgeOrg'); bo.textContent = nOrg || ''; bo.hidden = !nOrg; bo.classList.toggle('warn', !nVenc);
  $('#topSub').textContent = state.clientes.length ? plural(AL.delAsesor(state).length, 'cliente', 'clientes') + ' · ' + plural(nToca, 'finca toca visitar', 'fincas tocan visitar') : '';
  CUI.globo();
  pintarAvisoCopia();
}
const kpi = (label, val, cls = '') => `<div class="k ${cls}"><span>${esc(label)}</span><strong>${val}</strong></div>`;

function inicioVacio() {
  if (state.clientes.length) return '';
  return `<div class="vacio-ini"><h2>Bienvenido a Asesor</h2>
    <p>Para empezar:</p>
    <p>1. ${mxOn() ? '✓ Maestros conectados' : 'Conecta los maestros en ⚙ Ajustes'}<br>2. Trae tus datos de Visitas, Generador y Clientes en ⚙ Ajustes</p>
    <div class="actions"><button class="btn primary" data-act="ajustes">Abrir ajustes</button></div></div>`;
}

/* ----- Visitas ----- */
function headVisitas() {
  const fe = fincasEst(), toca = fe.filter((x) => x.e.toca).length;
  const segs = AL.seguimientos(state), venc = segs.filter((v) => v.seg && v.seg < hoy()).length;
  const desde = AL.sumarDias(hoy(), -30);
  const n30 = state.visitas.filter((v) => v.fecha >= desde).length;
  return `<div class="kpis three">${kpi('Toca visitar', toca + '<small> / ' + fe.length + '</small>', toca ? 'warn' : '')}${kpi('Seguimientos', segs.length + (venc ? '<small> · ' + venc + ' venc.</small>' : ''), venc ? 'warn' : '')}${kpi('Visitas 30 días', n30)}</div>`;
}
function filaFinca(x) {
  const cult = (x.f.cultivos || []).join(', ');
  const t = state.tareas.find((y) => y.tipo === 'Visita' && y.fin === x.f.id);
  const plan = t ? `<button class="pill plan${AL.vencida(t, hoy()) ? ' venc' : ''}" data-tarea="${esc(t.id)}">📅 ${esc(semanaTxt(t))}</button>`
    : `<span class="small">Planificar:</span>${SEMANAS.slice(0, 2).map(([txt, n]) => `<button class="chip xs" data-planif="${esc(x.f.id)}" data-cli="${esc(x.c.id)}" data-n="${n}">${txt}</button>`).join('')}`;
  return `<div class="fcard"><button class="row" data-visfin="${esc(x.f.id)}" data-cli="${esc(x.c.id)}"><div class="main"><div class="name">${esc(x.f.nombre)}${x.f.nueva ? '<span class="tag" style="background:var(--warn-soft);color:var(--warn)">nueva</span>' : ''}</div><div class="sub">${esc([x.c.nombre, cult].filter(Boolean).join(' · '))}</div></div>
    <div class="side"><div class="${x.e.toca ? 'neg' : ''}" style="font-weight:600">${esc(x.e.texto)}</div><div class="small">cada ${x.e.frec} d</div></div></button><div class="plan">${plan}</div></div>`;
}
function filaSeg(v) {
  const venc = v.seg && v.seg < hoy();
  return `<div class="mini ${venc ? 'vencido' : ''}"><button class="main" style="background:none;border:0;padding:0;text-align:left;flex:1;min-width:0" data-vis="${esc(v.id)}"><div class="name">${esc(v.accion)}</div>
    <div class="sub">${esc(nomCli(v.cli))} · ${esc(v.finNom || '')}</div><div class="sub fecha">${v.seg ? (venc ? 'Vencido el ' : 'Para el ') + fF(v.seg) : 'Sin fecha · visita del ' + fF(v.fecha)}</div></button>
    ${(() => { const t = state.tareas.find((y) => y.tipo === 'Seguimiento' && y.vis === v.id); return t ? `<button class="paid on" data-tarea="${esc(t.id)}">📅 ${esc(fechaCorta(t.limite) || 'sin fecha')}</button>` : `<button class="paid" data-planseg="${esc(v.id)}">Planificar</button>`; })()}
    <button class="paid" data-hecho="${esc(v.id)}">Hecho</button></div>`;
}
function filaVisita(v, conCliente = true) {
  const cult = v.cultivos.map((c) => c.c + (Object.keys(c.plagas || {}).length ? ': ' + AL.textoPlagas(c.plagas) : '')).join(' · ');
  const pend = (v.fotos || []).some((f) => !f.url);
  return `<button class="row" data-vis="${esc(v.id)}"><div class="main"><div class="name">${esc(v.finNom || '')}</div><div class="sub">${esc([conCliente ? nomCli(v.cli) : '', cult || 'Sin plagas anotadas'].filter(Boolean).join(' · '))}</div></div>
    <div class="side small">${fF(v.fecha)}${(v.fotos || []).length ? '<br>📷 ' + v.fotos.length + (pend ? ' ⏳' : '') : ''}</div></button>`;
}
/* Buscador de Visitas: todas las palabras escritas tienen que aparecer (finca, alias, cliente, cultivo o acción), sin importar tildes ni mayúsculas */
const coincide = (texto, q) => { const t = N(texto); return N(q).split(/\s+/).filter(Boolean).every((w) => t.includes(w)); };
function fincaTexto(x) {
  const m = IX && x.f.mid ? IX.fin.get(x.f.mid) : null;
  return [x.f.nombre, ...((m && m.alias) || []), x.c.nombre, ...(x.f.cultivos || [])].join(' ');
}
const visitaTexto = (v) => [v.finNom, nomCli(v.cli), v.accion, ...(v.cultivos || []).map((c) => c.c)].join(' ');
function viewVisitas() {
  const ini = inicioVacio(); if (ini) return ini;
  const seg = `<div class="seg">${[['toca', 'Toca visitar'], ['seg', 'Seguimientos'], ['ult', 'Últimas']].map(([k, t]) => `<button data-vseg="${k}" aria-pressed="${ui.vSeg === k}">${t}</button>`).join('')}</div>`;
  const q = ui.qV.trim();
  const buscador = (extra = '') => `<div class="toolbar"><input class="grow" type="search" id="qV" placeholder="Buscar finca, cliente o cultivo" value="${esc(ui.qV)}" autocomplete="off">${extra}</div>`;
  const nada = '<div class="empty">Nada coincide con la búsqueda.</div>';
  if (ui.vSeg === 'toca') {
    const fe0 = fincasEst();
    if (ui.cultV && !AL.cultivosDe(fe0).some((c) => N(c.nombre) === N(ui.cultV))) ui.cultV = '';
    const fe = fe0.filter((x) => AL.tieneCultivo(x.f, ui.cultV));
    // Al buscar se mira en todas las fincas, no solo en las que tocan
    const L = q ? fe.filter((x) => coincide(fincaTexto(x), q)) : ui.vTodas ? fe : fe.filter((x) => x.e.toca);
    const cv = ui.cultV ? `<div class="cult-res"><div><b>${plural(fe.length, 'finca', 'fincas')}</b> de ${esc(ui.cultV.toLowerCase())} · ${fe.filter((x) => x.e.toca).length} ${fe.filter((x) => x.e.toca).length === 1 ? 'toca' : 'tocan'} visitar</div><button class="btn primary sm" data-planc="${esc(ui.cultV)}">📅 Planificar visitas</button></div>` : '';
    return seg + buscador(`<button class="chip sm" data-vtodas aria-pressed="${ui.vTodas}">Ver todas (${fe.length})</button>`) + chipsCultivo(fe0, ui.cultV, 'data-cultv') + cv +
      (q ? `<p class="small" style="margin:0 2px 8px">${plural(L.length, 'finca encontrada', 'fincas encontradas')} entre todas las fincas${ui.cultV ? ' de ' + esc(ui.cultV.toLowerCase()) : ''}</p>` : '') +
      (L.length ? `<div class="list">${L.map(filaFinca).join('')}</div>` : q ? nada : `<div class="empty">${fe.length ? 'Ninguna finca' + (ui.cultV ? ' de ' + esc(ui.cultV.toLowerCase()) : '') + ' pasada de plazo 👍' : 'Sin fincas: conecta los maestros en ⚙ Ajustes.'}</div>`);
  }
  if (ui.vSeg === 'seg') {
    const L = AL.seguimientos(state).filter((v) => !q || coincide(visitaTexto(v), q));
    return seg + buscador() + (L.length ? `<div class="list">${L.map(filaSeg).join('')}</div>` : q ? nada : '<div class="empty">No hay seguimientos pendientes.</div>');
  }
  const T = AL.recientes(state.visitas).filter((v) => !q || coincide(visitaTexto(v), q)), L = T.slice(0, 60);
  return seg + buscador() + (L.length ? `<div class="list">${L.map((v) => filaVisita(v)).join('')}</div>` + (T.length > 60 ? `<p class="small" style="text-align:center">Se muestran las 60 últimas${q ? ' de ' + T.length : ''}. ${q ? 'Afina la búsqueda para ver el resto.' : 'El resto está en cada ficha de cliente y en la hoja.'}</p>` : '') : q ? nada : '<div class="empty">Todavía no hay visitas.</div>');
}

/* ----- Tratamientos ----- */
function headTrat() {
  const mes = hoy().slice(0, 7), desde = AL.sumarDias(hoy(), -30);
  return `<div class="kpis three">${kpi('Este mes', state.trat.filter((t) => (t.fecha || '').startsWith(mes)).length)}${kpi('Últimos 30 días', state.trat.filter((t) => t.fecha >= desde).length)}${CUI.listo() ? kpi('Por confirmar', CUI.pend().length, CUI.pend().length ? 'warn' : '') : kpi('Plantillas', state.plantillas.length)}</div>`;
}
function tratTexto(t) { return N([nomCli(t.cli), t.finNom, t.cultivo, t.problema, ...(t.prods || []).map((p) => p.nombre)].join(' ')); }
function filaTrat(t, conCliente = true) {
  const n = (t.prods || []).filter((p) => p.nombre).length;
  return `<button class="row" data-trat="${esc(t.id)}"><div class="main"><div class="name">${esc(conCliente ? nomCli(t.cli) + (t.finNom ? ' · ' + t.finNom : '') : (t.finNom || t.cultivo || 'Tratamiento'))}</div>
    <div class="sub">${esc([t.cultivo, t.problema, plural(n, 'producto', 'productos')].filter(Boolean).join(' · '))}</div></div><div class="side small">${fF(t.fecha)}</div></button>`;
}
function viewTrat() {
  const ini = inicioVacio(); if (ini) return ini;
  const q = N(ui.qT);
  const L = AL.recientes(state.trat).filter((t) => !q || tratTexto(t).includes(q));
  let html = (q ? '' : CUI.seccion()) + `<div class="toolbar"><input class="grow" type="search" id="qT" placeholder="Buscar cliente, finca, plaga o producto" value="${esc(ui.qT)}">
    <button class="chip sm" data-act="plantillas">Plantillas</button><button class="chip sm" data-act="excel">Excel</button></div>`;
  if (!L.length) return html + `<div class="empty">${state.trat.length ? 'Nada coincide con la búsqueda.' : 'Todavía no hay tratamientos.'}</div>`;
  let mes = '';
  for (const t of L.slice(0, 150)) {
    const m = (t.fecha || '').slice(0, 7);
    if (m !== mes) { if (mes) html += '</div>'; mes = m; html += `<div class="day">${m ? esc(mesLargo(m)) : 'Sin fecha'}</div><div class="list">`; }
    html += filaTrat(t);
  }
  return html + '</div>';
}

/* ----- Clientes: fichas, planes y cobros ----- */
function aniosDisponibles() {
  const ys = Object.keys(state.años).map(Number);
  for (const y of [HOYM().y, MESP().y]) if (!ys.includes(y)) ys.push(y);
  return ys.sort((a, b) => a - b);
}
/* Mientras no se elija otro mes a mano: en Planes, el mes de los planes (desde el 20, el siguiente); en Cobros, el mes en curso */
function mesPorDefecto() { if (ui.mesTocado) return; const q = ui.cSeg === 'planes' ? MESP() : HOYM(); ui.year = q.y; ui.month = q.m; }
const esMesP = (y, m) => { const P = MESP(); return P.y === y && P.m === m; };
function headClientes() {
  const H = HOYM();
  if (ui.cSeg === 'planes') {
    const s = statsPl(ui.year, ui.month), enMarcha = MESP().sig && esMesP(ui.year, ui.month);
    return `<div class="kpis three">${kpi('Clientes', s.clientes)}${kpi('Planes', s.planes)}${kpi('Enviados · ' + AL.MC[ui.month], s.pct == null ? '—' : Math.round(s.pct * 100) + ' %', s.pct != null && s.pct < 1 && !enMarcha ? 'warn' : '')}</div>`;
  }
  if (ui.cSeg === 'cobros') {
    const s = AL.statsCobros(state, ui.year, ui.month, H);
    return `<div class="kpis">${kpi('Cobrado ' + ui.year, eur0(s.cobradoAnio))}${kpi('Media al mes', eur0(s.media))}${kpi('Cobrado en ' + AL.MES[ui.month].toLowerCase(), eur0(s.cobradoMes))}${kpi('Pendiente anual', eur0(s.pendiente), s.pendiente ? 'warn' : '')}</div>`;
  }
  if (ui.cSeg === 'punt') {
    const s = AL.statsPuntuales(state, H.y, hoy());
    return `<div class="kpis three">${kpi('Trabajos ' + H.y, s.n)}${kpi('Facturado ' + H.y, eur0(s.facturado))}${kpi('Pendiente', eur0(s.pendiente) + (s.nPend ? '<small> · ' + s.nPend + '</small>' : ''), s.pendiente ? 'warn' : '')}</div>`;
  }
  const cs = AL.delAsesor(state).filter((c) => AL.activo(c, hoy()));
  const fe = fincasEst();
  return `<div class="kpis three">${kpi('Clientes', cs.length)}${kpi('Fincas', fe.length)}${kpi('Toca visitar', fe.filter((x) => x.e.toca).length, fe.some((x) => x.e.toca) ? 'warn' : '')}</div>`;
}
function selectorAnio() {
  const ahora = ui.cSeg === 'planes' ? MESP() : HOYM();
  return `<div class="toolbar"><select id="selYear" style="width:auto;flex:0 0 auto">${aniosDisponibles().map((y) => opt(y, y, y === ui.year)).join('')}<option value="nuevo">+ Año nuevo…</option></select>
    <div class="chips grow" id="meses">${AL.MC.map((n, i) => `<button class="chip sm ${ui.year === ahora.y && i === ahora.m ? 'now' : ''}" data-mes="${i}" aria-pressed="${i === ui.month}">${n}</button>`).join('')}</div></div>`;
}
const avisoAnio = (y) => `<div class="aviso-anio"><div><b>Aún no hay tabla de planes y cobros de ${y}</b><span>Pasan los clientes que siguen de alta, con sus planes y precio; todo queda en «No enviado» y pendiente de cobro.</span></div><button class="btn primary sm" data-act="crearanio" data-y="${y}">Crear ${y}</button></div>`;
function viewClientes() {
  const ini = inicioVacio(); if (ini) return ini;
  const seg = `<div class="seg">${[['fichas', 'Fichas'], ['planes', 'Planes'], ['cobros', 'Cobros'], ['punt', 'Puntuales']].map(([k, t]) => `<button data-cseg="${k}" aria-pressed="${ui.cSeg === k}">${t}</button>`).join('')}</div>`;
  if (ui.cSeg === 'fichas') {
    const feC = fincasEst();
    if (ui.cultC && !AL.cultivosDe(feC).some((c) => N(c.nombre) === N(ui.cultC))) ui.cultC = '';
    const barraC = `<div class="toolbar"><input class="grow" type="search" id="qC" placeholder="${ui.cultC ? 'Buscar cliente o finca' : 'Buscar cliente'}" value="${esc(ui.qC)}"></div>` + chipsCultivo(feC, ui.cultC, 'data-cultc');
    if (ui.cultC) return seg + barraC + vistaCultivo(ui.cultC, ui.qC.trim());
    const q = N(ui.qC);
    const L = [...AL.delAsesor(state), ...AL.soloPuntuales(state)].filter((c) => !q || N(c.nombre).includes(q));
    const rows = L.map((c) => {
      const fs = AL.fincasDe(state, IX, c.id);
      const punt = !c.ases;
      const toca = punt ? 0 : fs.filter((f) => !AL.fincaPuntual(state, f.id) && AL.estadoFinca(state, f.id, hoy()).toca).length;
      const u = AL.recientes(state.visitas.filter((v) => v.cli === c.id))[0];
      const baja = !AL.activo(c, hoy());
      const nP = state.puntuales.filter((p) => p.cli === c.id).length;
      return `<button class="row ${baja ? 'dim' : ''}" data-ficha="${esc(c.id)}"><div class="main"><div class="name">${esc(c.nombre)}${punt ? '<span class="tag tag-punt">puntual</span>' : ''}${baja ? '<span class="tag">baja</span>' : ''}${CUI.etiqueta(c)}${c.mid ? '' : '<span class="tag" style="background:var(--warn-soft);color:var(--warn)">sin maestro</span>'}</div>
        <div class="sub">${punt ? plural(nP, 'trabajo puntual', 'trabajos puntuales') : plural(fs.length, 'finca', 'fincas')} · ${u ? 'última visita ' + fF(u.fecha) : 'sin visitas'}</div></div>
        <div class="side">${toca && !baja ? `<div class="neg" style="font-weight:700">${toca}</div><div class="small">toca${toca === 1 ? '' : 'n'}</div>` : ''}</div></button>`;
    }).join('');
    return seg + barraC +
      (rows ? `<div class="list">${rows}</div>` : '<div class="empty">Ningún cliente coincide.</div>');
  }
  if (ui.cSeg === 'punt') {
    const q = ui.qP.trim();
    const T = AL.recientes(state.puntuales).filter((p) => (ui.punFiltro === 'todos' || !p.cobrado) && (!q || coincide(puntualTexto(p), q)));
    let html = seg + `<div class="toolbar"><input class="grow" type="search" id="qP" placeholder="Buscar cliente, finca o trabajo" value="${esc(ui.qP)}" autocomplete="off"></div>
      <div class="seg" style="max-width:260px">${[['todos', 'Todos'], ['pend', 'Sin cobrar']].map(([k, t]) => `<button data-punf="${k}" aria-pressed="${ui.punFiltro === k}">${t}</button>`).join('')}</div>`;
    if (!T.length) return html + `<div class="empty">${state.puntuales.length ? (q ? 'Nada coincide con la búsqueda.' : 'Todo cobrado 🎉') : 'Todavía no hay trabajos puntuales. Apúntalos con el botón de abajo.'}</div>`;
    let mes = '';
    for (const p of T.slice(0, 200)) {
      const m = (p.fecha || '').slice(0, 7);
      if (m !== mes) { if (mes) html += '</div>'; mes = m; html += `<div class="day">${m ? esc(mesLargo(m)) : 'Sin fecha'}</div><div class="list">`; }
      html += filaPuntual(p);
    }
    return html + '</div>';
  }
  if (ui.cSeg === 'planes') {
    const rows = AL.filasPlanes(state, ui.year, ui.month), hechos = hechosPa(ui.year, ui.month);
    if (!state.años[ui.year]) return seg + selectorAnio() + avisoAnio(ui.year);
    return seg + selectorAnio() + `<p class="small" style="margin:0 2px 8px">${MESP().sig && esMesP(ui.year, ui.month) ? 'Desde el día 20 sale el mes siguiente · ' : ''}Toca el estado para cambiarlo · toca el nombre para abrir la ficha</p>` +
      (rows.length ? `<div class="list">${rows.map((x) => { const st = x.r.env[ui.month] || 'N'; return `<div class="prow"><button class="who" data-ficha="${esc(x.c.id)}"><strong>${esc(x.c.nombre)}</strong><small>${plural(x.r.planes, 'plan', 'planes')}${st === 'N' && hechos(x.c.id) ? ' · ' + hechos(x.c.id) + ' ya hechos' : ''}</small></button><button class="estado ${st}" data-env="${esc(x.c.id)}">${AL.ESTADO_TXT[st]}</button></div>`; }).join('')}</div>`
        : '<div class="empty">No hay clientes con planes este mes.</div>');
  }
  const rows = AL.filas(state, ui.year).filter((x) => ui.cobFiltro === 'todos' || (!x.r.cob[ui.month] && AL.enRango(x.c, ui.year, ui.month) && Number(x.r.imp[ui.month]) > 0));
  return seg + selectorAnio() + `<div class="seg" style="max-width:260px">${[['todos', 'Todos'], ['pend', 'Pendientes']].map(([k, t]) => `<button data-cobf="${k}" aria-pressed="${ui.cobFiltro === k}">${t}</button>`).join('')}</div>` +
    (rows.length ? `<div class="list">${rows.map((x) => {
      const fuera = !AL.enRango(x.c, ui.year, ui.month);
      return `<div class="prow ${fuera ? 'off' : ''}"><button class="who" data-ficha="${esc(x.c.id)}"><strong>${esc(x.c.nombre)}${x.c.baja ? '<span class="tag">baja ' + esc(x.c.baja) + '</span>' : ''}</strong><small>${eur(x.r.precio)}/mes · ${plural(x.r.planes, 'plan', 'planes')}</small></button>
        <input class="amt ${x.r.man[ui.month] ? 'man' : ''}" type="text" inputmode="decimal" value="${esc(nf(Number(x.r.imp[ui.month]) || 0, 0, 2))}" data-imp="${esc(x.c.id)}" aria-label="Importe">
        <label class="sw"><input type="checkbox" data-cob="${esc(x.c.id)}" ${x.r.cob[ui.month] ? 'checked' : ''} aria-label="Cobrado"><i></i></label></div>`;
    }).join('')}</div>` : `<div class="empty">${ui.cobFiltro === 'pend' ? 'Nada pendiente este mes 🎉' : 'No hay clientes en ' + ui.year + '.'}</div>`);
}

/* ----- Eventos de la vista ----- */
function wireView() {
  const v = $('#view');
  $$('[data-vseg]', v).forEach((b) => { b.onclick = () => { ui.vSeg = b.dataset.vseg; renderAll(); }; });
  const vt = $('[data-vtodas]', v); if (vt) vt.onclick = () => { ui.vTodas = !ui.vTodas; renderAll(); };
  $$('[data-visfin]', v).forEach((b) => { b.onclick = () => abrirVisitaForm({ cli: b.dataset.cli, fin: b.dataset.visfin }); });
  $$('[data-vis]', v).forEach((b) => { b.onclick = () => abrirVisita(b.dataset.vis); });
  $$('[data-hecho]', v).forEach((b) => { b.onclick = () => marcarHecho(b.dataset.hecho); });
  $$('[data-planif]', v).forEach((b) => { b.onclick = () => planificarVisita(b.dataset.cli, b.dataset.planif, Number(b.dataset.n)); });
  $$('[data-planseg]', v).forEach((b) => { b.onclick = () => { const vi = state.visitas.find((x) => x.id === b.dataset.planseg); if (vi) abrirTareaForm(null, { tipo: 'Seguimiento', cli: vi.cli, fin: vi.fin, texto: vi.accion, vis: vi.id, limite: vi.seg ? AL.domingoDe(vi.seg) : AL.domingoEn(hoy(), 0) }); }; });
  $$('[data-tarea]', v).forEach((b) => { b.onclick = () => abrirTareaForm(state.tareas.find((x) => x.id === b.dataset.tarea)); });
  $$('[data-ofil]', v).forEach((el) => { el.onchange = () => { ui[el.dataset.ofil] = el.value; renderAll(); }; });
  $$('[data-oprio]', v).forEach((b) => { b.onclick = () => { ui.oPrio = b.dataset.oprio; renderAll(); }; });
  $$('[data-osem]', v).forEach((b) => { b.onclick = () => { ui.oSem = b.dataset.osem; renderAll(); }; });
  $$('[data-trat]', v).forEach((b) => { b.onclick = () => abrirTrat(b.dataset.trat); });
  $$('[data-ficha]', v).forEach((b) => { b.onclick = () => abrirFicha(b.dataset.ficha, true, ui.tab === 'clientes' && (ui.cSeg === 'planes' || ui.cSeg === 'cobros') ? ui.year : null); });
  $$('[data-cseg]', v).forEach((b) => { b.onclick = () => { if (ui.cSeg !== b.dataset.cseg) ui.mesTocado = false; ui.cSeg = b.dataset.cseg; renderAll(); }; });
  $$('[data-cobf]', v).forEach((b) => { b.onclick = () => { ui.cobFiltro = b.dataset.cobf; renderAll(); }; });
  $$('[data-punf]', v).forEach((b) => { b.onclick = () => { ui.punFiltro = b.dataset.punf; renderAll(); }; });
  wirePuntuales(v);
  CUI.wire(v);
  $$('[data-mes]', v).forEach((b) => { b.onclick = () => { ui.month = +b.dataset.mes; ui.mesTocado = true; renderAll(); }; });
  $$('[data-act="ajustes"]', v).forEach((b) => { b.onclick = abrirAjustes; });
  $$('[data-act="informes"]', v).forEach((b) => { b.onclick = abrirInformes; });
  const rY = $('#resY', v); if (rY) rY.onchange = () => { const y = Number(rY.value); ui.resY = y === HOYM().y ? null : y; renderAll(); };
  $$('[data-act="crearanio"]', v).forEach((b) => { b.onclick = () => {
    const y = Number(b.dataset.y) || resumenY().Y;
    if (!state.años[y] && confirm('¿Crear la tabla de ' + y + '? Pasan los clientes que siguen de alta, con sus planes y precio; todo queda en «No enviado» y pendiente de cobro.')) { commit((c) => { AL.crearAnio(c, y); }); toast('Tabla de ' + y + ' creada'); }
  }; });
  $$('[data-ir]', v).forEach((b) => { b.onclick = () => irA(b.dataset.ir); });
  $$('[data-cultc]', v).forEach((b) => { b.onclick = () => { ui.cultC = b.dataset.cultc; renderAll(); }; });
  $$('[data-cultv]', v).forEach((b) => { b.onclick = () => { ui.cultV = b.dataset.cultv; renderAll(); }; });
  $$('[data-planc]', v).forEach((b) => { b.onclick = () => abrirPlanificar(b.dataset.planc); });
  $$('.chips.cult', v).forEach((c) => { const on = $('[aria-pressed="true"]', c); if (on && on.scrollIntoView && c.scrollWidth > c.clientWidth) c.scrollLeft = Math.max(0, on.offsetLeft - c.clientWidth / 2 + on.offsetWidth / 2); });
  $$('[data-tmlug]', v).forEach((b) => { b.onclick = () => { tm.lugar = b.dataset.tmlug; tm.error = ''; saveTm(); renderAll(); if (!tiempoAlDia()) cargarTiempo(); }; });
  $$('[data-tmfr]', v).forEach((b) => { b.onclick = () => { tm.franja = b.dataset.tmfr; renderAll(); }; });
  $$('[data-act="tmact"]', v).forEach((b) => { b.onclick = () => cargarTiempo({ manual: true }); });
  const pl = $('[data-act="plantillas"]', v); if (pl) pl.onclick = abrirPlantillas;
  const ex = $('[data-act="excel"]', v); if (ex) ex.onclick = () => exportarExcel(AL.recientes(state.trat).filter((t) => !N(ui.qT) || tratTexto(t).includes(N(ui.qT))), ui.qT || 'todos');
  const meses = $('#meses', v); if (meses) { const on = $('[aria-pressed="true"]', meses); if (on && on.scrollIntoView) on.scrollIntoView({ inline: 'center', block: 'nearest' }); }
  const sy = $('#selYear', v);
  if (sy) sy.onchange = () => {
    if (sy.value === 'nuevo') {
      const ys = aniosDisponibles(), ny = ys.find((y) => !state.años[y]) || ys[ys.length - 1] + 1;
      if (confirm('¿Crear la tabla de ' + ny + '? Pasan los clientes que siguen de alta, con sus planes y precio; todo queda en «No enviado» y pendiente de cobro.')) {
        commit((c) => { AL.crearAnio(c, ny); }, { render: false }); ui.year = ny; ui.month = 0; ui.mesTocado = true;
      }
    } else { const q = ui.cSeg === 'planes' ? MESP() : HOYM(); ui.year = +sy.value; ui.month = ui.year === q.y ? q.m : (ui.year < q.y ? 11 : 0); ui.mesTocado = true; }
    renderAll();
  };
  $$('[data-env]', v).forEach((b) => { b.onclick = () => commit((c) => { const r = c.años[ui.year][b.dataset.env]; const cur = r.env[ui.month] || 'N'; r.env[ui.month] = AL.ESTADOS[(AL.ESTADOS.indexOf(cur) + 1) % 3]; }); });
  $$('[data-imp]', v).forEach((i) => { i.onchange = () => { const n = parseNum(i.value); commit((c) => { const r = c.años[ui.year][i.dataset.imp]; r.imp[ui.month] = isFinite(n) ? n : 0; r.man[ui.month] = true; }); }; i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); }; });
  $$('[data-cob]', v).forEach((i) => { i.onchange = () => commit((c) => { c.años[ui.year][i.dataset.cob].cob[ui.month] = i.checked; }); });
  const qT = $('#qT', v); if (qT) qT.oninput = () => { ui.qT = qT.value; const p = qT.selectionStart; renderAll(); const n = $('#qT'); n.focus(); n.setSelectionRange(p, p); };
  const qV = $('#qV', v); if (qV) qV.oninput = () => { ui.qV = qV.value; const p = qV.selectionStart; renderAll(); const n = $('#qV'); n.focus(); n.setSelectionRange(p, p); };
  const qP = $('#qP', v); if (qP) qP.oninput = () => { ui.qP = qP.value; const p = qP.selectionStart; renderAll(); const n = $('#qP'); n.focus(); n.setSelectionRange(p, p); };
  const qC = $('#qC', v); if (qC) qC.oninput = () => { ui.qC = qC.value; const p = qC.selectionStart; renderAll(); const n = $('#qC'); n.focus(); n.setSelectionRange(p, p); };
}
function marcarHecho(id) {
  if (commit((c) => { const v = c.visitas.find((x) => x.id === id); if (v) v.hecho = true; })) { toast('Seguimiento hecho'); redrawSheet(); }
}

/* ---------- Organización: tareas de clientes por semana ----------
   Visitas (desde «Toca visitar»), seguimientos (botón «Planificar»), tratamientos, planes y otras.
   La fecha límite es el domingo de la semana. Al terminar, la tarea pasa al registro oculto «hechas». */
const SEMANAS = [['Esta semana', 0], ['La que viene', 1], ['En 2 semanas', 2]];
const ICONO_TIPO = { Visita: '📍', Seguimiento: '🔁', Tratamiento: '🧪', Plan: '📄', Otra: '📝' };
const GRUPOS = { '-1': 'Vencidas', 0: 'Esta semana', 1: 'La semana que viene', 2: 'Dentro de 2 semanas', 3: 'Más adelante', 9: 'Sin fecha' };
const fechaCorta = (t) => (t ? new Date(t + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '');
function semanaTxt(t) {
  if (!t.limite) return 'sin fecha';
  const d = AL.diffDias(t.limite, hoy());
  if (d < 0) return 'vencida hace ' + plural(-d, 'día', 'días');
  return ['esta semana', 'la que viene', 'en 2 semanas'][AL.grupoSemana(t, hoy())] || 'hasta el ' + fechaCorta(t.limite);
}
const mesTxt = (k) => { const { y, m } = AL.mesDe(k); return AL.MES[m] + ' ' + y; };
const mesMas = (n) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
function textoTarea(t) {
  if (t.texto) return t.texto;
  if (t.tipo === 'Visita') return 'Visitar ' + (t.finNom || 'finca');
  if (t.tipo === 'Plan') return 'Plan de abonado' + (t.mes ? ' de ' + mesTxt(t.mes).toLowerCase() : '');
  if (t.tipo === 'Tratamiento') return 'Recomendación de tratamiento';
  return t.tipo;
}
function planificarVisita(cli, fin, n) {
  const f = AL.finca(state, IX, fin);
  const lim = AL.domingoEn(hoy(), n);
  if (commit((s) => { s.tareas.push({ id: uid('ta'), tipo: 'Visita', cli, fin, finNom: f ? f.nombre : '', texto: '', limite: lim, prioridad: 'Media', creada: hoy(), ts: Date.now() }); }))
    toast('Visita planificada hasta el domingo ' + fechaCorta(lim));
}
function headOrg() {
  const T = state.tareas, h = hoy();
  const sem = T.filter((t) => t.limite && AL.grupoSemana(t, h) === 0).length, venc = T.filter((t) => AL.vencida(t, h)).length;
  return `<div class="kpis three">${kpi('Esta semana', sem)}${kpi('Vencidas', venc, venc ? 'warn' : '')}${kpi('Pendientes', T.length)}</div>`;
}
function viewOrg() {
  const ini = inicioVacio(); if (ini) return ini;
  const h = hoy();
  const clis = [...AL.delAsesor(state), ...AL.soloPuntuales(state)].filter((c) => state.tareas.some((t) => t.cli === c.id));
  if (ui.oCli !== 'todos' && !clis.some((c) => c.id === ui.oCli)) ui.oCli = 'todos';
  const base = state.tareas.filter((t) => (ui.oCli === 'todos' || t.cli === ui.oCli) && (ui.oTipo === 'Todos' || t.tipo === ui.oTipo));
  const enSem = (t) => { const g = AL.grupoSemana(t, h); return ui.oSem === 'todas' || (ui.oSem === 'venc' ? g === -1 : ui.oSem === 'mas' ? g >= 2 : String(g) === ui.oSem); };
  const L = AL.ordenarTareas(base.filter((t) => (ui.oPrio === 'Todas' || t.prioridad === ui.oPrio) && enSem(t)), h);
  const nP = (p) => base.filter((t) => t.prioridad === p && enSem(t)).length;
  let html = `<div class="toolbar"><select class="grow" data-ofil="oCli" aria-label="Cliente"><option value="todos">Todos los clientes</option>${clis.map((c) => opt(c.id, c.nombre, c.id === ui.oCli)).join('')}</select>
    <select data-ofil="oTipo" aria-label="Tipo" style="width:auto;flex:0 0 auto">${['Todos', ...AL.TIPOS_TAREA].map((t) => opt(t, t === 'Todos' ? 'Todos los tipos' : ICONO_TIPO[t] + ' ' + t, t === ui.oTipo)).join('')}</select></div>
    <div class="chips">${[['todas', 'Todas'], ['venc', 'Vencidas'], ['0', 'Esta semana'], ['1', 'La que viene'], ['mas', 'Más adelante']].map(([k, t]) => `<button class="chip sm" data-osem="${k}" aria-pressed="${ui.oSem === k}">${t}</button>`).join('')}</div>
    <div class="chips">${['Todas', ...AL.PRIORIDADES].map((p) => `<button class="chip sm${p === 'Todas' ? '' : ' prio-' + p.toLowerCase()}" data-oprio="${p}" aria-pressed="${ui.oPrio === p}">${p}${p === 'Todas' ? '' : ' · ' + nP(p)}</button>`).join('')}</div>`;
  if (!L.length) return html + `<div class="empty">${state.tareas.length ? 'No hay tareas en este filtro.' : 'Aún no tienes tareas.<br>Planifica visitas desde «Toca visitar», seguimientos desde «Seguimientos» o pulsa «Nueva tarea».'}</div>`;
  let g0 = null;
  for (const t of L) {
    const g = AL.grupoSemana(t, h);
    if (g !== g0) {
      if (g0 !== null) html += '</div>';
      g0 = g;
      const dom = g >= 0 && g <= 2 ? ' · hasta el domingo ' + fechaCorta(AL.domingoEn(h, g)) : '';
      html += `<div class="day sem${g === -1 ? ' neg' : ''}">${GRUPOS[g]}${dom} <span>· ${L.filter((x) => AL.grupoSemana(x, h) === g).length}</span></div><div class="list">`;
    }
    html += filaTarea(t, h);
  }
  return html + '</div><p class="small" style="margin:14px 4px">Las visitas se cierran solas al guardar una visita a esa finca. Las demás: abre la tarea y pulsa el botón de terminar.</p>';
}

function filaTarea(t, h = hoy()) {
  const venc = AL.vencida(t, h);
  return `<button class="row tarea prio-${(t.prioridad || 'Media').toLowerCase()}${venc ? ' venc' : ''}" data-tarea="${esc(t.id)}"><div class="main"><div class="name">${ICONO_TIPO[t.tipo] || ''} ${esc(textoTarea(t))}</div>
      <div class="sub"><span class="pill prio">${esc(t.prioridad || 'Media')}</span>${esc([t.tipo, t.cli ? nomCli(t.cli) : '', t.tipo !== 'Visita' ? t.finNom : ''].filter(Boolean).join(' · '))}</div></div>
      <div class="side small${venc ? ' neg' : ''}">${esc(semanaTxt(t))}</div></button>`;
}

let ftar = null;
const mesTareaPlan = () => { const P = MESP(); return AL.ym(P.y, P.m); };
function abrirTareaForm(orig, pre = {}) {
  const nueva = !orig;
  ftar = orig ? { ...orig } : { id: null, tipo: pre.tipo || 'Visita', cli: pre.cli || '', fin: pre.fin || '', texto: pre.texto || '', vis: pre.vis || null, mes: pre.mes || mesTareaPlan(), limite: pre.limite || AL.domingoEn(hoy(), 0), prioridad: pre.prioridad || 'Media' };
  if (!ftar.mes) ftar.mes = mesTareaPlan();
  const titulo = nueva ? (ftar.tipo === 'Seguimiento' ? 'Planificar seguimiento' : 'Nueva tarea') : 'Tarea';
  openSheet(titulo, '', () => dibujarTareaForm(nueva));
  dibujarTareaForm(nueva);
}
function dibujarTareaForm(nueva) {
  const body = $('.sheet-body', sheetRoot); if (!body || !ftar) return;
  const f = ftar, h = hoy();
  const clis = [...AL.delAsesor(state).filter((c) => AL.activo(c, h) || c.id === f.cli), ...AL.soloPuntuales(state)];
  const fincas = f.cli ? AL.fincasDe(state, IX, f.cli) : [];
  if (f.fin && !fincas.some((x) => x.id === f.fin)) { const fo = AL.finca(state, IX, f.fin); fincas.push({ id: f.fin, nombre: (fo && fo.nombre) || f.finNom || f.fin }); }
  const tipos = f.tipo === 'Seguimiento' ? ['Seguimiento'] : AL.TIPOS_TAREA.filter((t) => t !== 'Seguimiento');
  const conFinca = f.tipo !== 'Plan';
  const { y, m } = AL.mesDe(f.mes);
  const sinPlanes = f.tipo === 'Plan' && f.cli && !((state.años[y] || {})[f.cli] && state.años[y][f.cli].planes > 0);
  const otra = !!f.limite && !SEMANAS.some(([, n]) => f.limite === AL.domingoEn(h, n));
  const fin = { Visita: ['Registrar visita', 'Se cierra sola al guardar la visita.'], Seguimiento: ['✓ Hecho', 'Marca también la acción pendiente de la visita como hecha.'], Tratamiento: ['Hacer tratamiento', 'Abre el formulario de tratamiento con el cliente y la finca; la tarea se cierra al guardarlo.'], Plan: ['✓ Plan enviado', 'Marca el plan de ' + mesTxt(f.mes).toLowerCase() + ' como enviado.'], Otra: ['✓ Hecha', ''] }[f.tipo];
  body.innerHTML = `
    <div class="fld"><span>Tipo</span><div class="chips wrap" data-tk="tipo">${tipos.map((t) => `<button type="button" class="chip" data-v="${t}" aria-pressed="${f.tipo === t}">${ICONO_TIPO[t]} ${t}</button>`).join('')}</div></div>
    <label class="fld"><span>Cliente${f.tipo === 'Otra' ? ' (opcional)' : ''}</span><select id="taCli" ${f.tipo === 'Seguimiento' ? 'disabled' : ''}><option value="">Elige un cliente…</option>${clis.map((c) => opt(c.id, c.nombre, c.id === f.cli)).join('')}</select></label>
    ${conFinca ? `<label class="fld"><span>Finca${f.tipo === 'Visita' ? '' : ' (opcional)'}</span><select id="taFin" ${f.cli && f.tipo !== 'Seguimiento' ? '' : 'disabled'}><option value="">${f.cli ? (f.tipo === 'Visita' ? 'Elige una finca…' : 'Sin finca concreta') : 'Primero elige el cliente'}</option>${fincas.map((x) => opt(x.id, x.nombre, x.id === f.fin)).join('')}</select></label>` : ''}
    ${f.tipo === 'Plan' ? `<div class="fld"><span>Plan del mes</span><div class="chips wrap" data-tk="mes">${[0, 1].map((n) => `<button type="button" class="chip" data-v="${mesMas(n)}" aria-pressed="${f.mes === mesMas(n)}">${mesTxt(mesMas(n))}</button>`).join('')}</div></div>${sinPlanes ? `<p class="hint warn">Este cliente no tiene planes en ${y}: al terminar solo se cerrará la tarea.</p>` : ''}` : ''}
    <label class="fld"><span>Tarea${f.tipo === 'Otra' ? '' : ' (opcional)'}</span><input type="text" id="taTx" autocomplete="off" value="${esc(f.texto)}" placeholder="${esc(f.tipo === 'Otra' ? 'Ej. Llamar para el análisis de suelo' : textoTarea({ ...f, texto: '', finNom: (fincas.find((x) => x.id === f.fin) || {}).nombre }))}"></label>
    <div class="fld"><span>Semana</span><div class="chips wrap" id="taSem">${SEMANAS.map(([txt, n]) => `<button type="button" class="chip" data-n="${n}" aria-pressed="${f.limite === AL.domingoEn(h, n)}">${txt}</button>`).join('')}<button type="button" class="chip" data-n="x" aria-pressed="${otra}">Otra fecha</button></div></div>
    <label class="fld"><span>Fecha límite${f.limite ? ' · ' + esc(semanaTxt(f)) : ''}</span><input type="date" id="taLi" value="${esc(f.limite)}"></label>
    <div class="fld"><span>Prioridad</span><div class="chips" data-tk="prioridad">${AL.PRIORIDADES.map((p) => `<button type="button" class="chip prio-${p.toLowerCase()}" data-v="${p}" aria-pressed="${f.prioridad === p}">${p}</button>`).join('')}</div></div>
    <div class="actions${nueva ? '' : ' two'}">${nueva ? '' : '<button class="btn danger" id="taDel">Borrar</button>'}<button class="btn${nueva ? ' primary' : ''}" id="taG">Guardar</button></div>
    ${nueva ? '' : `<div class="actions"><button class="btn primary" id="taFin2">${fin[0]}</button></div>${fin[1] ? `<p class="small">${esc(fin[1])}</p>` : ''}`}`;
  $$('[data-tk]', body).forEach((g) => { g.onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; ftar[g.dataset.tk] = b.dataset.v; if (g.dataset.tk === 'tipo' && ftar.tipo === 'Plan') ftar.fin = ''; redrawSheet(); }; });
  $('#taCli', body).onchange = (e) => { ftar.cli = e.target.value; ftar.fin = ''; redrawSheet(); };
  const fs = $('#taFin', body); if (fs) fs.onchange = (e) => { ftar.fin = e.target.value; };
  $('#taTx', body).oninput = (e) => { ftar.texto = e.target.value; };
  $('#taLi', body).onchange = (e) => { ftar.limite = e.target.value; redrawSheet(); };
  $('#taSem', body).onclick = (e) => {
    const b = e.target.closest('[data-n]'); if (!b) return;
    if (b.dataset.n === 'x') { const i = $('#taLi', body); i.focus(); try { i.showPicker(); } catch (_) { /* nada */ } return; }
    ftar.limite = AL.domingoEn(hoy(), Number(b.dataset.n)); redrawSheet();
  };
  $('#taG', body).onclick = () => { if (guardarTarea()) { closeSheet(); toast(nueva ? 'Tarea apuntada' : 'Tarea actualizada'); } };
  if (!nueva) {
    armDelete($('#taDel', body), () => { if (commit((s) => { s.tareas = s.tareas.filter((x) => x.id !== ftar.id); })) { closeSheet(); toast('Tarea borrada'); } });
    $('#taFin2', body).onclick = terminarDesdeForm;
  }
}
/* Valida y guarda. Devuelve la tarea guardada o null. */
function guardarTarea() {
  const f = ftar;
  if (f.tipo !== 'Otra' && !f.cli) { toast('Elige el cliente', true); return null; }
  if (f.tipo === 'Visita' && !f.fin) { toast('Elige la finca que hay que visitar', true); return null; }
  if (f.tipo === 'Otra' && !f.texto.trim()) { toast('Escribe la tarea', true); return null; }
  if (f.tipo === 'Visita' && state.tareas.some((t) => t.tipo === 'Visita' && t.fin === f.fin && t.id !== f.id)) { toast('Esa finca ya tiene una visita planificada', true); return null; }
  const fo = f.fin ? AL.finca(state, IX, f.fin) : null;
  const datos = { tipo: f.tipo, cli: f.cli || null, fin: f.tipo === 'Plan' ? null : (f.fin || null), finNom: f.tipo === 'Plan' ? '' : (fo ? fo.nombre : (f.fin ? f.finNom || '' : '')), texto: f.texto.trim(), limite: f.limite || '', prioridad: f.prioridad, vis: f.vis || null, mes: f.tipo === 'Plan' ? f.mes : null };
  let g = null;
  const ok = commit((s) => {
    if (!f.id) { g = { id: uid('ta'), ...datos, creada: hoy(), ts: Date.now() }; s.tareas.push(g); }
    else { const t = s.tareas.find((x) => x.id === f.id); if (!t) throw new Error('La tarea ya no existe'); Object.assign(t, datos); g = t; }
  });
  return ok ? structuredClone(g) : null;
}
function terminarDesdeForm() {
  const t = guardarTarea(); if (!t) return;
  if (t.tipo === 'Visita') { reopen(() => abrirVisitaForm({ cli: t.cli, fin: t.fin })); return; }
  if (t.tipo === 'Tratamiento') { reopen(() => { abrirTratForm({ cli: t.cli, fin: t.fin || '' }); tareaTrat = t.id; }); return; }
  const ok = commit((s) => {
    if (t.tipo === 'Seguimiento') { const v = s.visitas.find((x) => x.id === t.vis); if (v) v.hecho = true; else AL.terminarTarea(s, t.id, hoy()); }
    else if (t.tipo === 'Plan') { const { y, m } = AL.mesDe(t.mes); const r = (s.años[y] || {})[t.cli]; if (r && r.planes > 0) r.env[m] = 'E'; else AL.terminarTarea(s, t.id, hoy()); }
    else AL.terminarTarea(s, t.id, hoy());
  });
  if (ok) { closeSheet(); toast(t.tipo === 'Plan' ? 'Plan marcado como enviado · tarea hecha' : 'Tarea hecha'); }
}

/* ---------- Ficha de cliente ---------- */
let fichaVerTodo = { vis: false, trat: false };
/* Año de «Planes y cobros» en la ficha (2.0.4): el actual salvo que se abra desde la lista de otro año o se elija en la ficha */
let fichaY = null;
const anioFicha = () => (fichaY && aniosDisponibles().includes(fichaY) ? fichaY : HOYM().y);
function abrirFicha(id, nuevo = true, y = null) {
  if (nuevo) { fichaVerTodo = { vis: false, trat: false }; fichaY = y; }
  const c = AL.cliente(state, id); if (!c) return;
  if (partida()) { ui.fSel = id; pintarDetalle(0); marcarFicha(true); return; } // ordenador: al lado de la lista
  const draw = () => {
    const cl = AL.cliente(state, id); if (!cl) { closeSheet(); return; }
    const body = $('.sheet-body', sheetRoot);
    body.innerHTML = fichaHTML(cl);
    wireFicha(body, cl);
  };
  openSheet(c.nombre, '', draw);
  draw();
}
function fichaHTML(c) {
  const h = hoy(), fs = AL.fincasDe(state, IX, c.id);
  const ests = fs.map((f) => ({ f, e: AL.estadoFinca(state, f.id, h), p: !c.ases || AL.fincaPuntual(state, f.id) }));
  const toca = ests.filter((x) => !x.p && x.e.toca).length;
  const pun = AL.recientes(state.puntuales.filter((p) => p.cli === c.id));
  const vis = AL.recientes(state.visitas.filter((v) => v.cli === c.id));
  const tr = AL.recientes(state.trat.filter((t) => t.cli === c.id));
  const segs = AL.seguimientos(state, c.id);
  const y = anioFicha(), m = y === HOYM().y ? HOYM().m : -1, r = (state.años[y] || {})[c.id];
  let html = `<div class="fhead"><div class="kpis">${kpi('Última visita', vis[0] ? fF(vis[0].fecha) + '<small> · ' + esc(vis[0].finNom || '') + '</small>' : 'Ninguna')}${c.ases ? kpi('Fincas que tocan', toca + '<small> de ' + ests.filter((x) => !x.p).length + '</small>', toca ? 'warn' : '') : kpi('Trabajos puntuales', pun.length)}</div></div>
    <div class="actions two"><button class="btn primary" data-f="visita">Nueva visita</button><button class="btn" data-f="trat">Nuevo tratamiento</button></div>`;
  const cas = CUI.casilla(c); if (cas) html += `<div style="margin-top:12px">${cas}</div>`;
  html += `<div class="sec"><h3>Fincas (${fs.length})</h3><button data-f="finca">+ Finca</button></div>`;
  if (c.ases && fs.length) html += '<p class="small" style="margin:0 2px 8px">«Puntual»: finca que solo asesoras puntualmente; no sale en «Toca visitar».</p>';
  html += fs.length ? `<div class="list compact">${ests.map(({ f, e, p }) => `<div class="mini"><button class="main" style="background:none;border:0;padding:0;text-align:left;flex:1;min-width:0;display:flex;justify-content:space-between;gap:10px;align-items:center" data-ffin="${esc(f.id)}"><div><div class="name">${esc(f.nombre)}${f.nueva ? '<span class="tag" style="background:var(--warn-soft);color:var(--warn)">pendiente de alta</span>' : ''}</div><div class="sub">${esc((f.cultivos || []).join(', ') || 'Sin cultivos')}</div></div><div class="side ${!p && e.toca ? 'alerta' : ''}">${esc(e.texto)}</div></button>${c.ases ? `<button class="paid${AL.fincaPuntual(state, f.id) ? ' punt' : ' off'}" data-fpunt="${esc(f.id)}" aria-pressed="${AL.fincaPuntual(state, f.id)}" title="Finca puntual: no sale en «Toca visitar»">Puntual</button>` : ''}</div>`).join('')}</div>`
    : `<p class="small">${c.mid ? 'Este cliente no tiene fincas en el maestro.' : 'Cliente sin enlazar con el maestro: sus fincas aparecerán al enlazarlo.'}</p>`;
  if (segs.length) html += `<div class="sec"><h3>Seguimientos (${segs.length})</h3></div><div class="list compact">${segs.map(filaSeg).join('')}</div>`;
  html += `<div class="sec"><h3>Visitas (${vis.length})</h3>${vis.length > 5 ? `<button data-f="vistodas">${fichaVerTodo.vis ? 'Ver menos' : 'Ver todas'}</button>` : ''}</div>`;
  html += vis.length ? `<div class="list compact">${(fichaVerTodo.vis ? vis : vis.slice(0, 5)).map((v) => filaVisita(v, false)).join('')}</div>` : '<p class="small">Sin visitas.</p>';
  html += `<div class="sec"><h3>Tratamientos (${tr.length})</h3>${tr.length > 5 ? `<button data-f="trattodos">${fichaVerTodo.trat ? 'Ver menos' : 'Ver todos'}</button>` : ''}</div>`;
  html += tr.length ? `<div class="list compact">${(fichaVerTodo.trat ? tr : tr.slice(0, 5)).map((t) => filaTrat(t, false)).join('')}</div>` : '<p class="small">Sin tratamientos.</p>';
  html += `<div class="sec"><h3>Trabajos puntuales (${pun.length})</h3><button data-f="puntual">+ Trabajo</button></div>`;
  if (pun.length) {
    const pend = pun.filter((p) => !p.cobrado).reduce((a, p) => a + (Number(p.importe) || 0), 0);
    html += `<p class="small" style="margin:0 2px 8px">Total ${eur(pun.reduce((a, p) => a + (Number(p.importe) || 0), 0))} · sin cobrar ${eur(pend)}</p><div class="list compact">${pun.map((p) => filaPuntual(p, false)).join('')}</div>`;
  } else html += '<p class="small">Sin trabajos puntuales.</p>';
  if (c.punt && !c.ases && !r) {
    html += `<div class="sec"><h3>Cliente</h3></div>
      <p class="small" style="margin:0 2px 8px">Cliente solo de trabajos puntuales: no tiene cuota y sus fincas no salen en «Toca visitar».</p>
      <button class="switch" data-f="ases" role="switch" aria-checked="false">Asesoramiento mensual<i></i></button>
      <div class="box"><div><span>Maestro de clientes</span><b>${c.mid ? esc(c.mid) : (state.mxPend.some((p) => p.tipo === 'cliente' && p.ref === c.id) ? 'Alta pedida' : 'Sin enlazar')}</b></div></div>
      ${c.mid ? '' : '<div class="actions"><button class="btn" data-f="enlazar">Enlazar con el maestro</button></div>'}`;
    return html;
  }
  const ysF = aniosDisponibles();
  html += `<div class="sec"><h3 class="sec-anio">Planes y cobros ${ysF.length > 1 ? `<select id="fY" aria-label="Año de planes y cobros">${ysF.map((a) => opt(a, a, a === y)).join('')}</select>` : y}</h3>${r ? '<button data-f="plancob">Editar</button>' : ''}</div>`;
  if (r) {
    let cob = 0, pend = 0;
    for (let i = 0; i < 12; i++) { const imp = Number(r.imp[i]) || 0; if (r.cob[i]) cob += imp; else if (AL.enRango(c, y, i)) pend += imp; }
    html += `<p class="small" style="margin:0 2px 8px">${plural(r.planes, 'plan', 'planes')} · ${eur(r.precio)}/mes · cobrado ${eur(cob)} · pendiente ${eur(pend)}</p>
      <div class="mgrid">${AL.MC.map((n, i) => `<div class="mcell ${i === m ? 'now' : ''}"><b>${n}</b>${r.planes > 0 ? `<div class="e ${r.env[i]}">${{ E: 'Enviado', N: 'Falta', A: 'N/A' }[r.env[i]]}</div>` : ''}<div class="c ${r.cob[i] ? 'si' : ''}">${r.cob[i] ? 'Cobrado' : (AL.enRango(c, y, i) && Number(r.imp[i]) ? eur0(r.imp[i]) : '—')}</div></div>`).join('')}</div>`;
  } else html += `<div class="actions"><button class="btn" data-f="plancob">Añadir a planes y cobros ${y}</button></div>`;
  html += `<div class="sec"><h3>Informes</h3></div>
    <div class="actions two"><button class="btn" data-f="infanual">📘 Resumen anual</button><button class="btn" data-f="infext">🧾 Extracto de deuda</button></div>`;
  html += `<div class="sec"><h3>Cliente</h3></div>
    <button class="switch" data-f="ases" role="switch" aria-checked="${!!c.ases}">Mostrar en Asesor<i></i></button>
    <div class="grid2"><label class="fld"><span>Primer mes de asesoramiento</span><input type="month" id="fAlta" value="${esc(c.alta || '')}"></label>
    <label class="fld"><span>Baja (último mes)</span><input type="month" id="fBaja" value="${esc(c.baja || '')}"></label></div>
    <div class="box"><div><span>Maestro de clientes</span><b>${c.mid ? esc(c.mid) : (state.mxPend.some((p) => p.tipo === 'cliente' && p.ref === c.id) ? 'Alta pedida' : 'Sin enlazar')}</b></div></div>
    ${c.mid ? '' : '<div class="actions"><button class="btn" data-f="enlazar">Enlazar con el maestro</button></div>'}`;
  return html;
}
function wireFicha(body, c) {
  const on = (k, fn) => { $$(`[data-f="${k}"]`, body).forEach((b) => { b.onclick = fn; }); };
  on('visita', () => abrirVisitaForm({ cli: c.id }));
  on('trat', () => abrirTratForm({ cli: c.id }));
  on('finca', () => abrirFincaNueva(c.id));
  on('vistodas', () => { fichaVerTodo.vis = !fichaVerTodo.vis; redrawSheet(); });
  on('trattodos', () => { fichaVerTodo.trat = !fichaVerTodo.trat; redrawSheet(); });
  on('plancob', () => abrirPlanCobro(c.id, anioFicha()));
  const fY = $('#fY', body); if (fY) fY.onchange = () => { fichaY = Number(fY.value); fY.blur(); redrawSheet(); };
  on('enlazar', () => abrirEnlazarCliente(c.id));
  on('ases', () => { commit((s) => { const x = AL.cliente(s, c.id); x.ases = !x.ases; if (x.ases) x.punt = false; }); redrawSheet(); toast(AL.cliente(state, c.id).ases ? 'Se muestra en Asesor' : 'Oculto de las listas de Asesor (sus datos se conservan)'); });
  on('puntual', () => abrirPuntualForm(null, { cli: c.id }));
  on('infanual', () => reopen(() => abrirInforme('anual', { cli: c.id })));
  on('infext', () => reopen(() => abrirInforme('extracto', { cli: c.id })));
  $$('[data-fpunt]', body).forEach((b) => { b.onclick = () => { const id = b.dataset.fpunt; commit((s) => { if (!s.finPunt) s.finPunt = {}; if (s.finPunt[id]) delete s.finPunt[id]; else s.finPunt[id] = true; }); redrawSheet(); toast(AL.fincaPuntual(state, id) ? 'Finca puntual: ya no sale en «Toca visitar»' : 'La finca vuelve a «Toca visitar»'); }; });
  CUI.wireCasillas(body, redrawSheet);
  wirePuntuales(body);
  $$('[data-ffin]', body).forEach((b) => { b.onclick = () => abrirVisitaForm({ cli: c.id, fin: b.dataset.ffin }); });
  $$('[data-vis]', body).forEach((b) => { b.onclick = () => abrirVisita(b.dataset.vis); });
  $$('[data-hecho]', body).forEach((b) => { b.onclick = () => marcarHecho(b.dataset.hecho); });
  $$('[data-trat]', body).forEach((b) => { b.onclick = () => abrirTrat(b.dataset.trat); });
  const fa = $('#fAlta', body), fb = $('#fBaja', body);
  if (fa) fa.onchange = () => commit((s) => { AL.cliente(s, c.id).alta = fa.value || null; });
  if (fb) fb.onchange = () => commit((s) => { AL.cliente(s, c.id).baja = fb.value || null; });
}

/* Alta de una finca nueva para un cliente (entra en el maestro con Revisar = Sí) */
function abrirFincaNueva(cliId, alGuardar) {
  const c = AL.cliente(state, cliId); if (!c) return;
  let cultivos = [];
  const body = openSheet('Finca nueva · ' + c.nombre, '');
  const draw = () => {
    body.innerHTML = `<label class="fld"><span>Nombre de la finca</span><input id="fnN" type="text" autocomplete="off" value="${esc(($('#fnN', body) || {}).value || '')}"></label>
      <div class="fld"><span>Cultivos</span><div class="chips wrap">${state.cultivos.map((x) => `<button class="chip sm" data-cv="${esc(x)}" aria-pressed="${cultivos.includes(x)}">${esc(x)}</button>`).join('')}</div></div>
      <p class="hint">${mxOn() ? 'Se dará de alta en el maestro de fincas (queda en amarillo para que la revises).' : 'Conecta los maestros para darla de alta allí.'}</p>
      <div class="actions"><button class="btn primary" id="fnG">Guardar finca</button></div>`;
    $$('[data-cv]', body).forEach((b) => { b.onclick = () => { const x = b.dataset.cv; cultivos = cultivos.includes(x) ? cultivos.filter((y) => y !== x) : [...cultivos, x]; draw(); }; });
    $('#fnG', body).onclick = () => {
      const nombre = $('#fnN', body).value.trim();
      if (!nombre) return toast('Escribe el nombre de la finca', true);
      if (AL.buscarFincaCli(state, IX, cliId, nombre)) return toast('Ese cliente ya tiene una finca con ese nombre', true);
      const id = uid('f');
      if (commit((s) => { s.fincasNuevas.push({ id, cli: cliId, nombre, cultivos }); pedirAlta(s, 'finca', id, {}); })) {
        toast('Finca guardada'); refreshMx({});
        if (alGuardar) alGuardar(id); else reopen(() => abrirFicha(cliId));
      }
    };
  };
  draw();
}

/* Planes y cobros de un cliente en un año */
function abrirPlanCobro(cliId, y) {
  const c = AL.cliente(state, cliId); if (!c) return;
  const H = HOYM();
  let r = (state.años[y] || {})[cliId];
  if (!r) {
    const body = openSheet('Planes y cobros ' + y + ' · ' + c.nombre, `
      <div class="grid2"><label class="fld"><span>Planes de abonado</span><input id="pcP" type="text" inputmode="numeric" value="1"></label>
      <label class="fld"><span>Precio/mes (€)</span><input id="pcR" type="text" inputmode="decimal" value="0"></label></div>
      <label class="fld"><span>Primer mes de asesoramiento</span><input type="month" id="pcA" value="${esc(c.alta || AL.ym(y, y === H.y ? H.m : 0))}"></label>
      <div class="actions"><button class="btn primary" id="pcG">Añadir a ${y}</button></div>`);
    $('#pcG', body).onclick = () => {
      const planes = Math.max(0, Math.round(parseNum($('#pcP', body).value) || 0)), precio = Math.max(0, parseNum($('#pcR', body).value) || 0);
      let mas = [];
      if (commit((s) => { const x = AL.cliente(s, cliId); if (!x.alta) x.alta = $('#pcA', body).value || null; mas = AL.altaEnAnio(s, y, cliId, planes, precio); })) {
        if (mas.length) toast('Añadido a ' + y + ' y también a ' + mas.join(', '));
        reopen(() => abrirFicha(cliId, true, y));
      }
    };
    return;
  }
  const body = openSheet('Planes y cobros ' + y + ' · ' + c.nombre, `
    <div class="grid2"><label class="fld"><span>Planes de abonado</span><input id="pcP" type="text" inputmode="numeric" value="${r.planes}"></label>
    <label class="fld"><span>Precio/mes (€)</span><input id="pcR" type="text" inputmode="decimal" value="${esc(nf(r.precio, 0, 2))}"></label></div>
    <p class="hint">${y > H.y ? 'Al cambiar el precio cambian todos los meses de ' + y : 'Al cambiar el precio solo cambian los meses desde ' + AL.MES[Math.min(H.m, 11)].toLowerCase()} que no estén cobrados ni editados a mano.</p>
    <div class="ygrid" style="grid-template-columns:40px 96px 1fr 52px">${AL.MC.map((n, i) => `<span>${n}</span><button class="estado ${r.env[i]}" data-pe="${i}" style="height:34px;padding:0 8px;font-size:12.5px">${AL.ESTADO_TXT[r.env[i]]}</button><input class="amt ${r.man[i] ? 'man' : ''}" type="text" inputmode="decimal" data-pi="${i}" value="${esc(nf(Number(r.imp[i]) || 0, 0, 2))}"><label class="sw"><input type="checkbox" data-pc="${i}" ${r.cob[i] ? 'checked' : ''}><i></i></label>`).join('')}</div>
    <div class="actions"><button class="btn primary" id="pcG">Guardar</button><button class="btn danger" id="pcB">Quitar de ${y}</button></div>`);
  const env = r.env.slice();
  $$('[data-pe]', body).forEach((b) => { b.onclick = () => { const i = +b.dataset.pe; env[i] = AL.ESTADOS[(AL.ESTADOS.indexOf(env[i]) + 1) % 3]; b.className = 'estado ' + env[i]; b.textContent = AL.ESTADO_TXT[env[i]]; }; });
  $('#pcG', body).onclick = () => {
    commit((s) => {
      const x = s.años[y][cliId];
      x.planes = Math.max(0, Math.round(parseNum($('#pcP', body).value) || 0));
      x.env = env.slice();
      // Primero los importes tocados a mano y los cobros; luego el precio (que no toca esos meses)
      $$('[data-pi]', body).forEach((i) => { const k = +i.dataset.pi, v = parseNum(i.value); const n = isFinite(v) ? v : 0; if (n !== (Number(x.imp[k]) || 0)) { x.imp[k] = n; x.man[k] = true; } });
      $$('[data-pc]', body).forEach((i) => { x.cob[+i.dataset.pc] = i.checked; });
      const precio = Math.max(0, parseNum($('#pcR', body).value) || 0);
      if (precio !== x.precio) AL.cambiarPrecio(s, cliId, y, precio, H);
    });
    toast('Guardado'); reopen(() => abrirFicha(cliId, true, y));
  };
  armDelete($('#pcB', body), () => { commit((s) => { delete s.años[y][cliId]; }); toast('Quitado de ' + y); reopen(() => abrirFicha(cliId, true, y)); });
}

/* Enlazar un cliente con una ficha del maestro o pedir su alta */
function abrirEnlazarCliente(cliId, volver) {
  const c = AL.cliente(state, cliId); if (!c) return;
  if (!IX) return toast('Conecta primero los maestros (⚙ Ajustes)', true);
  const usados = new Set(state.clientes.filter((x) => x.mid && x.id !== cliId).map((x) => x.mid));
  const ms = [...IX.cli.values()].filter((m) => MX.norm(m.tipo) !== 'proveedor').sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const body = openSheet('Enlazar · ' + c.nombre, `
    <p class="small" style="margin-top:0">Elige su ficha en el maestro de clientes. Si ya la usa otro cliente de Asesor, se unen los dos (visitas, tratamientos, planes y cobros).</p>
    <label class="fld"><span>Ficha del maestro</span><select id="enS"><option value="">Elige…</option>${ms.map((m) => opt(m.id, m.nombre + ' · ' + m.id + (usados.has(m.id) ? ' (ya en Asesor)' : ''), false)).join('')}</select></label>
    <div class="actions"><button class="btn primary" id="enG">Enlazar</button><button class="btn" id="enA">No está: darlo de alta en el maestro</button></div>`);
  $('#enG', body).onclick = () => {
    const mid = $('#enS', body).value; if (!mid) return toast('Elige la ficha', true);
    const m = IX.cli.get(mid);
    const ok = commit((s) => {
      const otro = s.clientes.find((x) => x.mid === mid && x.id !== cliId);
      s.mxPend = s.mxPend.filter((p) => !(p.tipo === 'cliente' && p.ref === cliId));
      if (otro) AL.unirCliente(s, cliId, otro.id); else { const x = AL.cliente(s, cliId); x.mid = mid; x.nombre = m.nombre; }
      AL.aplicarMaestros(s, IX, uid);
    });
    if (!ok) return;
    toast('Enlazado'); const dest = state.clientes.find((x) => x.mid === mid);
    reopen(() => (volver ? volver() : abrirFicha(dest.id)));
  };
  $('#enA', body).onclick = () => {
    if (!mxOn()) return toast('Conecta primero los maestros', true);
    commit((s) => {
      pedirAlta(s, 'cliente', cliId, { nombre: c.nombre, tipo: 'Cliente', servicios: ['Asesoría'] });
      s.fincasNuevas.filter((f) => f.cli === cliId).forEach((f) => pedirAlta(s, 'finca', f.id, {})); // sus fincas, detrás
    });
    toast('Alta pedida'); refreshMx({}); reopen(() => (volver ? volver() : abrirFicha(cliId)));
  };
}

/* ---------- Selector de cliente (visita y tratamiento) ---------- */
function opcionesCliente(sel) {
  const ases = AL.delAsesor(state).filter((c) => AL.activo(c, hoy()) || c.id === sel);
  const usados = new Set(state.clientes.map((c) => c.mid).filter(Boolean));
  const otros = IX ? [...IX.cli.values()].filter((m) => !usados.has(m.id) && !MX.deBaja(m) && MX.norm(m.tipo) !== 'proveedor').sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) : [];
  const ocultos = state.clientes.filter((c) => !c.ases && !c.punt && c.id !== sel).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const punt = AL.soloPuntuales(state);
  return `<option value="">Elige un cliente…</option><optgroup label="Clientes de Asesor">${ases.map((c) => opt(c.id, c.nombre, c.id === sel)).join('')}</optgroup>` +
    (punt.length ? `<optgroup label="Clientes de trabajos puntuales">${punt.map((c) => opt(c.id, c.nombre, c.id === sel)).join('')}</optgroup>` : '') +
    (ocultos.length || otros.length ? `<optgroup label="Otros clientes del maestro">${ocultos.map((c) => opt(c.id, c.nombre, false)).join('')}${otros.map((m) => opt('mx:' + m.id, m.nombre, sel === 'mx:' + m.id)).join('')}</optgroup>` : '') +
    `<option value="__nuevo"${sel === '__nuevo' ? ' selected' : ''}>+ Cliente nuevo…</option>`;
}
/* Convierte la elección del desplegable en un cliente de Asesor (dentro de commit) */
function resolverCliente(s, val, nombreNuevo) {
  if (val === '__nuevo') {
    const nombre = String(nombreNuevo || '').trim(); if (!nombre) throw new Error('Escribe el nombre del cliente nuevo');
    const m = IX ? MX.buscarCliente(IX, nombre) : null;
    let c = m ? s.clientes.find((x) => x.mid === m.id) : s.clientes.find((x) => N(x.nombre) === N(nombre));
    if (c) { if (!c.punt) c.ases = true; return c.id; }
    c = { id: uid('c'), mid: m ? m.id : null, nombre: m ? m.nombre : nombre, ases: true, alta: hoy().slice(0, 7), baja: null };
    s.clientes.push(c);
    if (!m) pedirAlta(s, 'cliente', c.id, { nombre, tipo: 'Cliente', servicios: ['Asesoría'] });
    return c.id;
  }
  if (val.startsWith('mx:')) {
    const mid = val.slice(3), m = IX && IX.cli.get(mid);
    let c = s.clientes.find((x) => x.mid === mid);
    if (!c) { c = { id: uid('c'), mid, nombre: m ? m.nombre : mid, ases: true, alta: hoy().slice(0, 7), baja: null }; s.clientes.push(c); }
    if (!c.punt) c.ases = true; return c.id;
  }
  const c = AL.cliente(s, val); if (!c) throw new Error('Elige el cliente');
  if (!c.punt) c.ases = true; return c.id;
}

/* ---------- Trabajos puntuales (1.5.0) ----------
   Trabajos sueltos con precio cerrado (visita e informe, tratamientos, analíticas…), aparte de la cuota mensual.
   Cuentan como asesoría: en Cobros de la hoja salen en el mes del trabajo, pendientes hasta marcarlos cobrados. */
const puntualTexto = (p) => [nomCli(p.cli), p.finNom, p.tipo, p.texto].join(' ');
function filaPuntual(p, conCliente = true) {
  const tit = conCliente ? nomCli(p.cli) + (p.finNom ? ' · ' + p.finNom : '') : (p.finNom || p.tipo || 'Trabajo');
  const sub = [AL.ICONO_PUNTUAL[p.tipo] ? AL.ICONO_PUNTUAL[p.tipo] + ' ' + p.tipo : p.tipo, p.texto, fF(p.fecha)].filter(Boolean).join(' · ');
  return `<div class="prow"><button class="who" data-pun="${esc(p.id)}"><strong>${esc(tit)}</strong><small>${esc(sub)}</small></button>
    <span class="pimp">${esc(eur(Number(p.importe) || 0))}</span>
    <label class="sw"><input type="checkbox" data-pcob="${esc(p.id)}" ${p.cobrado ? 'checked' : ''} aria-label="Cobrado"><i></i></label></div>`;
}
function wirePuntuales(root) {
  $$('[data-pun]', root).forEach((b) => { b.onclick = () => { const p = state.puntuales.find((x) => x.id === b.dataset.pun); if (p) abrirPuntualForm(p); }; });
  $$('[data-pcob]', root).forEach((i) => { i.onchange = () => { commit((s) => { const p = s.puntuales.find((x) => x.id === i.dataset.pcob); if (p) { p.cobrado = i.checked; p.fCobro = i.checked ? hoy() : ''; } }); redrawSheet(); toast(i.checked ? 'Cobrado' : 'Sin cobrar'); }; });
}
let fpu = null;
function abrirPuntualForm(orig, pre = {}) {
  fpu = orig
    ? { id: orig.id, fecha: orig.fecha || hoy(), cliSel: orig.cli || '', cliNuevo: '', finSel: orig.fin || (orig.finNom ? '__texto' : ''), finTexto: orig.fin ? '' : (orig.finNom || ''), tipo: orig.tipo || 'Otro', texto: orig.texto || '', imp: nf(Number(orig.importe) || 0, 0, 2), cobrado: !!orig.cobrado, fCobro: orig.fCobro || '' }
    : { id: null, fecha: hoy(), cliSel: pre.cli || '', cliNuevo: '', finSel: pre.fin || '', finTexto: '', tipo: pre.tipo || AL.TIPOS_PUNTUAL[0], texto: '', imp: '', cobrado: false, fCobro: '' };
  openSheet(orig ? 'Trabajo puntual' : 'Nuevo trabajo puntual', '', dibujarPuntualForm);
  dibujarPuntualForm();
}
/* Clientes para un trabajo puntual: los de Asesor, los puntuales, el resto del maestro y uno nuevo */
function opcionesClientePuntual(sel) {
  const ases = AL.delAsesor(state).filter((c) => AL.activo(c, hoy()) || c.id === sel);
  const punt = AL.soloPuntuales(state);
  const usados = new Set(state.clientes.map((c) => c.mid).filter(Boolean));
  const ocultos = state.clientes.filter((c) => !c.ases && !c.punt).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const otros = IX ? [...IX.cli.values()].filter((m) => !usados.has(m.id) && !MX.deBaja(m) && MX.norm(m.tipo) !== 'proveedor').sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) : [];
  return `<option value="">Elige un cliente…</option><optgroup label="Clientes de Asesor">${ases.map((c) => opt(c.id, c.nombre, c.id === sel)).join('')}</optgroup>` +
    (punt.length ? `<optgroup label="Clientes de trabajos puntuales">${punt.map((c) => opt(c.id, c.nombre, c.id === sel)).join('')}</optgroup>` : '') +
    (ocultos.length || otros.length ? `<optgroup label="Otros clientes del maestro">${ocultos.map((c) => opt(c.id, c.nombre, c.id === sel)).join('')}${otros.map((m) => opt('mx:' + m.id, m.nombre, sel === 'mx:' + m.id)).join('')}</optgroup>` : '') +
    `<option value="__nuevo"${sel === '__nuevo' ? ' selected' : ''}>+ Cliente nuevo…</option>`;
}
function fincasParaPuntual(val) {
  if (!val || val === '__nuevo') return [];
  if (val.startsWith('mx:')) {
    const mid = val.slice(3);
    return IX ? [...IX.fin.values()].filter((f) => f.clienteId === mid).map((f) => ({ id: f.id, nombre: f.nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) : [];
  }
  return AL.fincasDe(state, IX, val);
}
/* Convierte la elección en un cliente de Asesor (dentro de commit). Un cliente que no estaba entra como «solo puntual»:
   sin cuota y sin «Toca visitar». Uno que ya estaba no cambia. */
function resolverClientePuntual(s, val, nombreNuevo) {
  const crear = (m, nombre) => {
    const idFijo = m ? 'cm-' + m.id : null;
    const c = { id: idFijo && !AL.cliente(s, idFijo) ? idFijo : uid('c'), mid: m ? m.id : null, nombre: m ? m.nombre : nombre, ases: false, punt: true, alta: null, baja: null };
    s.clientes.push(c);
    if (!m) pedirAlta(s, 'cliente', c.id, { nombre, tipo: 'Cliente', servicios: ['Asesoría puntual'] });
    return c.id;
  };
  if (val === '__nuevo') {
    const nombre = String(nombreNuevo || '').trim(); if (!nombre) throw new Error('Escribe el nombre del cliente nuevo');
    const m = IX ? MX.buscarCliente(IX, nombre) : null;
    const c = m ? s.clientes.find((x) => x.mid === m.id) : s.clientes.find((x) => N(x.nombre) === N(nombre));
    return c ? c.id : crear(m, nombre);
  }
  if (val.startsWith('mx:')) {
    const mid = val.slice(3), m = IX && IX.cli.get(mid);
    const c = s.clientes.find((x) => x.mid === mid);
    return c ? c.id : crear(m || { id: mid, nombre: mid }, '');
  }
  const c = AL.cliente(s, val); if (!c) throw new Error('Elige el cliente');
  return c.id;
}
function dibujarPuntualForm() {
  const body = $('.sheet-body', sheetRoot); if (!body || !fpu) return;
  const f = fpu, nueva = !f.id;
  const fincas = fincasParaPuntual(f.cliSel);
  if (f.finSel && f.finSel !== '__texto' && !fincas.some((x) => x.id === f.finSel)) { const fo = AL.finca(state, IX, f.finSel); fincas.push({ id: f.finSel, nombre: (fo && fo.nombre) || f.finSel }); }
  body.innerHTML = `
    <label class="fld"><span>Fecha del trabajo</span><input type="date" id="puF" value="${esc(f.fecha)}"></label>
    <label class="fld"><span>Cliente</span><select id="puC">${opcionesClientePuntual(f.cliSel)}</select></label>
    ${f.cliSel === '__nuevo' ? `<label class="fld"><span>Nombre del cliente nuevo</span><input type="text" id="puCN" autocomplete="off" value="${esc(f.cliNuevo)}"></label><p class="hint">Entra como cliente solo de trabajos puntuales (sin cuota) y se da de alta en el maestro.</p>` : ''}
    <label class="fld"><span>Finca (opcional)</span><select id="puFi" ${f.cliSel ? '' : 'disabled'}><option value="">${f.cliSel ? 'Sin finca concreta' : 'Primero elige el cliente'}</option>${fincas.map((x) => opt(x.id, x.nombre, x.id === f.finSel)).join('')}<option value="__texto"${f.finSel === '__texto' ? ' selected' : ''}>Otra (escribir el nombre)…</option></select></label>
    ${f.finSel === '__texto' ? `<label class="fld"><span>Nombre de la finca</span><input type="text" id="puFT" autocomplete="off" value="${esc(f.finTexto)}"></label>` : ''}
    <div class="fld"><span>Tipo de trabajo</span><div class="chips wrap" id="puT">${AL.TIPOS_PUNTUAL.map((t) => `<button type="button" class="chip" data-v="${esc(t)}" aria-pressed="${f.tipo === t}">${AL.ICONO_PUNTUAL[t]} ${esc(t)}</button>`).join('')}</div></div>
    <label class="fld"><span>Descripción</span><input type="text" id="puD" autocomplete="off" value="${esc(f.texto)}" placeholder="Ej. Informe de nutrición del almendro"></label>
    <label class="fld"><span>Importe (€ sin IVA)</span><input type="text" id="puI" inputmode="decimal" autocomplete="off" value="${esc(f.imp)}" placeholder="0,00"></label>
    <button class="switch" id="puCo" role="switch" aria-checked="${f.cobrado}">Cobrado<i></i></button>
    ${f.cobrado ? `<label class="fld"><span>Fecha de cobro</span><input type="date" id="puFC" value="${esc(f.fCobro || hoy())}"></label>` : ''}
    <div class="actions${nueva ? '' : ' two'}">${nueva ? '' : '<button class="btn danger" id="puB">Borrar</button>'}<button class="btn primary" id="puG">Guardar</button></div>`;
  const val = (id, k) => { const el = $(id, body); if (el) el.oninput = el.onchange = () => { fpu[k] = el.value; }; };
  val('#puF', 'fecha'); val('#puCN', 'cliNuevo'); val('#puFT', 'finTexto'); val('#puD', 'texto'); val('#puI', 'imp'); val('#puFC', 'fCobro');
  $('#puC', body).onchange = (e) => { fpu.cliSel = e.target.value; fpu.finSel = ''; redrawSheet(); };
  $('#puFi', body).onchange = (e) => { fpu.finSel = e.target.value; redrawSheet(); };
  $('#puT', body).onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; fpu.tipo = b.dataset.v; redrawSheet(); };
  $('#puCo', body).onclick = () => { fpu.cobrado = !fpu.cobrado; if (fpu.cobrado && !fpu.fCobro) fpu.fCobro = hoy(); redrawSheet(); };
  $('#puG', body).onclick = () => { if (guardarPuntual()) { closeSheet(); toast(nueva ? 'Trabajo puntual apuntado' : 'Trabajo actualizado'); refreshMx({}); } };
  if (!nueva) armDelete($('#puB', body), () => { if (commit((s) => { s.puntuales = s.puntuales.filter((x) => x.id !== fpu.id); })) { closeSheet(); toast('Trabajo borrado'); } });
}
function guardarPuntual() {
  const f = fpu;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.fecha || '')) { toast('Pon la fecha del trabajo', true); return false; }
  if (!f.cliSel) { toast('Elige el cliente', true); return false; }
  if (f.cliSel === '__nuevo' && !f.cliNuevo.trim()) { toast('Escribe el nombre del cliente nuevo', true); return false; }
  const imp = parseNum(f.imp);
  if (!isFinite(imp) || imp <= 0) { toast('Escribe el importe del trabajo', true); return false; }
  if (f.finSel === '__texto' && !f.finTexto.trim()) { toast('Escribe el nombre de la finca o elige «Sin finca concreta»', true); return false; }
  if (f.tipo === 'Otro' && !f.texto.trim()) { toast('Escribe en qué consiste el trabajo', true); return false; }
  return commit((s) => {
    const cli = resolverClientePuntual(s, f.cliSel, f.cliNuevo);
    let fin = null, finNom = '';
    if (f.finSel === '__texto') finNom = f.finTexto.trim();
    else if (f.finSel) { const fo = AL.finca(s, IX, f.finSel); fin = f.finSel; finNom = fo ? fo.nombre : ((fincasParaPuntual(f.cliSel).find((x) => x.id === f.finSel) || {}).nombre || ''); }
    const datos = { fecha: f.fecha, cli, fin, finNom, tipo: f.tipo, texto: f.texto.trim(), importe: Math.round(imp * 100) / 100, cobrado: !!f.cobrado, fCobro: f.cobrado ? (f.fCobro || hoy()) : '' };
    if (!f.id) s.puntuales.push({ id: uid('pu'), ...datos, ts: Date.now() });
    else { const p = s.puntuales.find((x) => x.id === f.id); if (!p) throw new Error('El trabajo ya no existe'); Object.assign(p, datos); }
  });
}

/* ---------- Formulario de visita ---------- */
let fv = null;
const nuevoBorrador = () => ({ id: null, fecha: hoy(), cli: '', cliNuevo: '', fin: '', finNuevo: '', cultivos: [], vis: {}, sel: {}, añadidos: [], obs: '', accion: '', seg: '', fotos: [], hecho: false });
function guardarBorrador() {
  if (!fv || fv.id || !fv.tocado) return;
  const c = { ...fv, fotos: [] };
  dbSet('borrador', c).catch(() => {});
}
async function abrirVisitaForm({ cli = '', fin = '', visita = null } = {}) {
  let restaurado = false;
  if (visita) {
    fv = { ...nuevoBorrador(), id: visita.id, fecha: visita.fecha, cli: visita.cli, fin: visita.fin, finNomPrev: visita.finNom || '', obs: visita.obs || '', accion: visita.accion || '', seg: visita.seg || '', hecho: !!visita.hecho, fotos: (visita.fotos || []).map((f) => ({ ...f })) };
    cargarFinca(fv, visita.fin);
    for (const cv of visita.cultivos) { if (!fv.cultivos.some((x) => N(x) === N(cv.c))) fv.cultivos.push(cv.c); fv.sel[cv.c] = { fen: cv.fen || '', plagas: { ...(cv.plagas || {}) } }; }
    fv.cultivos.forEach((x) => { fv.vis[x] = visita.cultivos.some((cv) => N(cv.c) === N(x)); });
    for (const f of fv.fotos) if (!f.url) { const g = await fotoGet(f.k).catch(() => null); if (g) f.preview = 'data:' + g.mime + ';base64,' + g.base64; }
  } else {
    const b = (!cli && !fin) ? await dbGet('borrador').catch(() => null) : null;
    if (b && b.tocado && (b.cli || b.fin)) { fv = { ...nuevoBorrador(), ...b, fotos: [] }; restaurado = true; }
    else {
      fv = nuevoBorrador();
      if (fin) { const f = AL.finca(state, IX, fin); fv.cli = (f && f.cli) || cli; cargarFinca(fv, fin); } else fv.cli = cli;
      dbDel('borrador').catch(() => {});
    }
  }
  fv.restaurado = restaurado;
  openSheet(visita ? 'Editar visita' : 'Nueva visita', '', dibujarVisitaForm);
  dibujarVisitaForm();
}
function cargarFinca(b, finId) {
  b.fin = finId || ''; b.finNuevo = ''; b.cultivos = []; b.vis = {}; b.sel = {}; b.añadidos = [];
  const f = finId ? AL.finca(state, IX, finId) : null;
  if (f) b.cultivos = (f.cultivos || []).slice();
  asegurarSel(b);
}
function asegurarSel(b) { b.cultivos.forEach((c) => { if (!b.sel[c]) b.sel[c] = { fen: '', plagas: {} }; if (b.vis[c] === undefined) b.vis[c] = true; }); }

function dibujarVisitaForm() {
  const body = $('.sheet-body', sheetRoot); if (!body || !fv) return;
  const cliReal = fv.cli && !fv.cli.startsWith('mx:') && fv.cli !== '__nuevo' ? fv.cli : null;
  const fincas = cliReal ? AL.fincasDe(state, IX, cliReal) : [];
  if (fv.fin && fv.fin !== '__nuevo' && !fincas.some((f) => f.id === fv.fin)) fincas.push({ id: fv.fin, nombre: fv.finNomPrev || (AL.finca(state, IX, fv.fin) || {}).nombre || fv.fin, cultivos: [] });
  const finSel = fv.fin && fincas.some((f) => f.id === fv.fin) ? fv.fin : (fv.fin === '__nuevo' ? '__nuevo' : '');
  const fObj = finSel && finSel !== '__nuevo' ? (AL.finca(state, IX, finSel) || { id: finSel, nombre: fv.finNomPrev || finSel, cultivos: [] }) : null;
  const est = fObj ? AL.estadoFinca(state, fObj.id, hoy()) : null;
  const hayCli = !!fv.cli;
  const resto = state.cultivos.filter((c) => !fv.cultivos.some((x) => N(x) === N(c)));
  body.innerHTML = `
    ${fv.restaurado ? '<div class="banner"><span>Has recuperado una visita sin terminar.</span><button class="btn" id="vfDesc">Descartar</button></div>' : ''}
    <label class="fld"><span>Fecha</span><input type="date" id="vfFecha" value="${esc(fv.fecha)}"></label>
    <label class="fld"><span>Cliente</span><select id="vfCli">${opcionesCliente(fv.cli)}</select></label>
    ${fv.cli === '__nuevo' ? `<label class="fld"><span>Nombre del cliente nuevo</span><input type="text" id="vfCliN" autocomplete="off" value="${esc(fv.cliNuevo)}"></label>` : ''}
    <label class="fld"><span>Finca</span><select id="vfFin" ${hayCli ? '' : 'disabled'}><option value="">${hayCli ? 'Elige una finca…' : 'Primero elige el cliente'}</option>${fincas.map((f) => opt(f.id, f.nombre, f.id === finSel)).join('')}${hayCli ? opt('__nuevo', '+ Finca nueva…', finSel === '__nuevo') : ''}</select></label>
    ${finSel === '__nuevo' ? `<label class="fld"><span>Nombre de la finca nueva</span><input type="text" id="vfFinN" autocomplete="off" value="${esc(fv.finNuevo)}"></label>` : ''}
    ${est ? `<p class="hint">Última visita: ${est.ultima ? fF(est.ultima.fecha) + ' (' + esc(est.texto) + ')' : 'ninguna'}.</p>` : ''}
    ${fv.cultivos.map((c) => bloqueCultivo(c, fObj && fObj.id)).join('')}
    ${(fObj || finSel === '__nuevo') ? `<label class="fld"><span>${fv.cultivos.length ? 'Añadir otro cultivo a la finca' : 'Cultivos de la finca'}</span><select id="vfAddC"><option value="">Añadir cultivo…</option>${resto.map((c) => opt(c, c, false)).join('')}</select></label>` : ''}
    <label class="fld"><span>Observaciones generales</span><textarea class="inp" id="vfObs" placeholder="Lo que has visto en la finca">${esc(fv.obs)}</textarea></label>
    <label class="fld"><span>Acción pendiente</span><input type="text" id="vfAcc" autocomplete="off" placeholder="Ej. Volver a mirar el riego del sector 2" value="${esc(fv.accion)}"></label>
    <label class="fld"><span>Fecha de seguimiento</span><input type="date" id="vfSeg" value="${esc(fv.seg)}"></label>
    <div class="quick">${[7, 15, 30].map((n) => `<button class="chip" data-sum="${n}">+${n} días</button>`).join('')}</div>
    <div class="fld"><span>Fotos (máx. 8)</span></div>
    <div class="thumbs">${fv.fotos.map((f, i) => `<div class="thumb">${f.preview ? `<img src="${f.preview}" alt="">` : (f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener" style="display:grid;place-items:center;height:100%;font-size:12px">Ver en Drive</a>` : '')}<button data-qf="${i}" aria-label="Quitar">×</button>${f.url ? '' : '<span class="pend">por subir</span>'}</div>`).join('')}
      ${fv.fotos.length < 8 ? '<label class="filebtn">📷 Añadir<input type="file" id="vfFotos" accept="image/*" multiple></label>' : ''}</div>
    <div class="actions"><button class="btn primary" id="vfG">${fv.id ? 'Guardar cambios' : 'Guardar visita'}</button></div>`;
  wireVisitaForm(body);
}
function bloqueCultivo(c, finId) {
  const s = fv.sel[c] || { fen: '', plagas: {} };
  const on = fv.vis[c] !== false;
  const plagas = AL.ordenPlagas(state, c);
  return `<div class="cbloque ${on ? '' : 'off'}"><div class="cab"><b>${esc(c)}</b><button class="switch" data-vc="${esc(c)}" role="switch" aria-checked="${on}">visitado<i></i></button></div>
    <div class="cuerpo">
      <label class="fld"><span>Estado fenológico</span><select data-fen="${esc(c)}"><option value="">Sin indicar</option>${state.fenologias.map((f) => opt(f.nombre, f.nombre, N(f.nombre) === N(s.fen))).join('')}</select></label>
      <div class="nueva"><input type="text" data-nfen="${esc(c)}" placeholder="Nuevo estado fenológico"><button class="btn" data-addfen="${esc(c)}">Añadir</button></div>
      ${vigVisita(c, finId)}
      <div class="fld" style="margin-top:14px"><span>Plagas y enfermedades · toca para subir el nivel (leve, media, alta, quitar)</span></div>
      <div class="chips wrap">${plagas.map((p) => { const n = s.plagas[p.nombre] || ''; return `<button class="chip sm ${n ? 'nivel-' + n : ''}" data-pl="${esc(p.nombre)}" data-c="${esc(c)}">${esc(p.nombre)}${n ? ' · ' + n : ''}</button>`; }).join('') || '<span class="small">Aún no hay ninguna. Añade la primera.</span>'}</div>
      <div class="nueva"><input type="text" data-nplaga="${esc(c)}" placeholder="Nueva plaga o enfermedad"><button class="btn" data-addplaga="${esc(c)}">Añadir</button></div>
    </div></div>`;
}
function wireVisitaForm(body) {
  const toque = () => { fv.tocado = true; guardarBorrador(); };
  body.addEventListener('input', () => { fv.tocado = true; }, { once: true });
  const d = $('#vfDesc', body); if (d) d.onclick = () => { dbDel('borrador').catch(() => {}); fv = nuevoBorrador(); dibujarVisitaForm(); };
  $('#vfFecha', body).onchange = (e) => { fv.fecha = e.target.value; toque(); };
  $('#vfCli', body).onchange = (e) => { fv.cli = e.target.value; cargarFinca(fv, ''); toque(); redrawSheet(); };
  const cn = $('#vfCliN', body); if (cn) cn.oninput = (e) => { fv.cliNuevo = e.target.value; toque(); };
  $('#vfFin', body).onchange = (e) => { const v = e.target.value; if (v === '__nuevo') { cargarFinca(fv, ''); fv.fin = '__nuevo'; } else cargarFinca(fv, v); toque(); redrawSheet(); };
  const fn = $('#vfFinN', body); if (fn) fn.oninput = (e) => { fv.finNuevo = e.target.value; toque(); };
  const ac = $('#vfAddC', body); if (ac) ac.onchange = (e) => { const c = e.target.value; if (!c) return; fv.cultivos.push(c); fv.añadidos.push(c); asegurarSel(fv); toque(); redrawSheet(); };
  $('#vfObs', body).oninput = (e) => { fv.obs = e.target.value; toque(); };
  $('#vfAcc', body).oninput = (e) => { fv.accion = e.target.value; toque(); };
  $('#vfSeg', body).onchange = (e) => { fv.seg = e.target.value; toque(); };
  $$('[data-sum]', body).forEach((b) => { b.onclick = () => { fv.seg = AL.sumarDias(fv.fecha || hoy(), +b.dataset.sum); $('#vfSeg', body).value = fv.seg; toque(); }; });
  $$('[data-vc]', body).forEach((b) => { b.onclick = () => { const c = b.dataset.vc; fv.vis[c] = fv.vis[c] === false; toque(); redrawSheet(); }; });
  $$('[data-fen]', body).forEach((s) => { s.onchange = () => { fv.sel[s.dataset.fen].fen = s.value; toque(); }; });
  $$('[data-pl]', body).forEach((b) => {
    b.onclick = () => {
      const s = fv.sel[b.dataset.c], p = b.dataset.pl;
      const sig = AL.NIVELES[(AL.NIVELES.indexOf(s.plagas[p] || '') + 1) % AL.NIVELES.length];
      if (sig) s.plagas[p] = sig; else delete s.plagas[p];
      toque(); redrawSheet();
    };
  });
  $$('[data-addplaga]', body).forEach((b) => {
    b.onclick = () => {
      const c = b.dataset.addplaga, inp = $(`[data-nplaga="${CSS.escape(c)}"]`, body);
      const n = AL.limpiar(inp.value); if (!n) return;
      commit((s) => { AL.altaPlaga(s, n); }, { render: false });
      const p = state.plagas.find((x) => N(x.nombre) === N(n));
      fv.sel[c].plagas[p.nombre] = fv.sel[c].plagas[p.nombre] || 'leve'; toque(); redrawSheet();
    };
  });
  wireVigVisita(body, toque);
  $$('[data-addfen]', body).forEach((b) => {
    b.onclick = () => {
      const c = b.dataset.addfen, inp = $(`[data-nfen="${CSS.escape(c)}"]`, body);
      const n = AL.limpiar(inp.value); if (!n) return;
      commit((s) => { AL.altaFen(s, n); }, { render: false });
      fv.sel[c].fen = state.fenologias.find((x) => N(x.nombre) === N(n)).nombre; toque(); redrawSheet();
    };
  });
  $$('[data-qf]', body).forEach((b) => { b.onclick = () => { fv.fotos.splice(+b.dataset.qf, 1); redrawSheet(); }; });
  const fi = $('#vfFotos', body);
  if (fi) fi.onchange = async () => {
    const files = Array.from(fi.files || []).slice(0, 8 - fv.fotos.length);
    for (const f of files) { try { const r = await comprimir(f); fv.fotos.push({ k: uid('ft'), preview: r.preview, base64: r.base64, mime: r.mime, nueva: true }); } catch (_) { toast('Una foto no se pudo leer', true); } }
    fv.tocado = true; redrawSheet();
  };
  $('#vfG', body).onclick = guardarVisita;
}
function comprimir(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      const max = 1280, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', 0.72); URL.revokeObjectURL(url);
      res({ mime: 'image/jpeg', base64: d.split(',')[1], preview: d });
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('imagen')); };
    img.src = url;
  });
}
/* Logo de las recomendaciones: reducido, porque viaja en la copia a los otros aparatos */
function comprimirLogo(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      let d = '';
      for (const max of [480, 360, 240]) {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        const png = c.toDataURL('image/png'), jpg = c.toDataURL('image/jpeg', 0.88);
        d = png.length <= 60000 ? png : jpg;
        if (d.length <= 60000) break;
      }
      URL.revokeObjectURL(url); res(d);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('imagen')); };
    img.src = url;
  });
}
async function guardarVisita() {
  const b = fv;
  if (!b.cli) return toast('Elige el cliente', true);
  if (b.cli === '__nuevo' && !b.cliNuevo.trim()) return toast('Escribe el nombre del cliente nuevo', true);
  if (!b.fin || (b.fin === '__nuevo' && !b.finNuevo.trim())) return toast('Elige la finca o escribe el nombre de la nueva', true);
  const cvis = b.cultivos.filter((c) => b.vis[c] !== false);
  if (!cvis.length) return toast('Marca al menos un cultivo visitado (añade los cultivos de la finca si no tiene)', true);
  if (/https?:\/\/|script\.google\.com/i.test(b.accion)) return toast('En «Acción pendiente» hay un enlace: escribe solo lo que hay que revisar', true);
  const nuevas = b.fotos.filter((f) => f.nueva);
  const vid = b.id || uid('v');
  try { for (const f of nuevas) await fotoPut({ k: f.k, vid, mime: f.mime, base64: f.base64 }); }
  catch (e) { return toast('No se pudieron guardar las fotos en el móvil: ' + (e.message || e), true); }
  const ok = commit((s) => {
    const cli = resolverCliente(s, b.cli, b.cliNuevo);
    let fin = b.fin;
    if (fin === '__nuevo') {
      fin = AL.buscarFincaCli(s, IX, cli, b.finNuevo);
      if (!fin) { fin = uid('f'); s.fincasNuevas.push({ id: fin, cli, nombre: b.finNuevo.trim(), cultivos: b.cultivos.slice() }); pedirAlta(s, 'finca', fin, {}); }
    }
    const f = AL.finca(s, IX, fin);
    // Cultivos añadidos a la finca
    const faltan = b.cultivos.filter((c) => !(f && f.cultivos.some((x) => N(x) === N(c))));
    if (faltan.length) {
      const nv = s.fincasNuevas.find((x) => x.id === fin);
      if (nv) nv.cultivos = AL.uniq([...(nv.cultivos || []), ...faltan]);
      else {
        s.cultivosExtra[fin] = AL.uniq([...(s.cultivosExtra[fin] || []), ...faltan]);
        const m = IX && IX.fin.get(fin);
        if (m) pedirAlta(s, 'cultivo', fin, { nombre: m.nombre, clienteId: m.clienteId, clienteNombre: nomCliS(s, cli), cultivos: AL.uniq([...(m.cultivos || []), ...s.cultivosExtra[fin]]) });
      }
    }
    const v = {
      id: vid, fecha: b.fecha || hoy(), cli, fin, finNom: f ? f.nombre : (b.finNuevo.trim() || b.finNomPrev || ''),
      cultivos: cvis.map((c) => ({ c, fen: (b.sel[c] || {}).fen || '', plagas: { ...((b.sel[c] || {}).plagas || {}) } })),
      obs: b.obs.trim(), accion: b.accion.trim(), seg: b.accion.trim() ? b.seg : '', hecho: b.accion.trim() ? !!b.hecho : false,
      fotos: b.fotos.map((x) => (x.url ? { k: x.k, url: x.url } : { k: x.k, url: null })), ts: Date.now(),
    };
    const i = s.visitas.findIndex((x) => x.id === vid);
    if (i > -1) { v.ts = s.visitas[i].ts; v.origen = s.visitas[i].origen; s.visitas[i] = v; }
    else {
      s.visitas.push(v);
      v.cultivos.forEach((cv) => {
        Object.keys(cv.plagas).forEach((n) => { const p = AL.altaPlaga(s, n); p.usos[cv.c] = (p.usos[cv.c] || 0) + 1; });
        if (cv.fen) { const fe = AL.altaFen(s, cv.fen); fe.usos = (fe.usos || 0) + 1; }
      });
    }
  });
  if (!ok) { for (const f of nuevas) await fotoDel(f.k).catch(() => {}); return; }
  // Fotos quitadas al editar: fuera de la cola
  const quedan = new Set(b.fotos.map((f) => f.k));
  for (const f of await fotoTodas().catch(() => [])) if (f.vid === vid && !quedan.has(f.k)) await fotoDel(f.k).catch(() => {});
  dbDel('borrador').catch(() => {});
  fv = null;
  await contarFotos();
  toast(b.id ? 'Visita actualizada' : 'Visita guardada (' + plural(cvis.length, 'cultivo', 'cultivos') + ')');
  closeSheet(); refreshMx({}); runSync();
  if (b.id) setTimeout(() => abrirVisita(vid), 60);
}
const nomCliS = (s, id) => { const c = AL.cliente(s, id); return c ? c.nombre : ''; };

/* ---------- Detalle de una visita ---------- */
async function abrirVisita(id) {
  const v = state.visitas.find((x) => x.id === id); if (!v) return;
  const prev = {};
  for (const f of v.fotos || []) if (!f.url) { const g = await fotoGet(f.k).catch(() => null); if (g) prev[f.k] = 'data:' + g.mime + ';base64,' + g.base64; }
  const draw = () => {
    const x = state.visitas.find((y) => y.id === id); if (!x) { closeSheet(); return; }
    const body = $('.sheet-body', sheetRoot);
    body.innerHTML = `<div class="box"><div><span>Fecha</span><b>${fF(x.fecha)}</b></div><div><span>Cliente</span><b>${esc(nomCli(x.cli))}</b></div><div><span>Finca</span><b>${esc(x.finNom || '')}</b></div></div>
      ${x.cultivos.map((cv) => `<div class="cbloque"><div class="cab"><b>${esc(cv.c)}</b><span class="small">${esc(cv.fen || 'Fenología sin indicar')}</span></div>
        <div class="chips wrap" style="margin-top:8px">${Object.keys(cv.plagas || {}).map((n) => `<span class="chip sm nivel-${cv.plagas[n]}" style="display:inline-flex;align-items:center">${esc(n)} · ${cv.plagas[n]}</span>`).join('') || '<span class="small">Sin plagas anotadas</span>'}</div></div>`).join('')}
      ${x.obs ? `<h3>Observaciones</h3><p style="white-space:pre-wrap;margin-top:0">${esc(x.obs)}</p>` : ''}
      ${x.accion ? `<h3>Acción pendiente</h3><div class="mini ${x.hecho ? '' : (x.seg && x.seg < hoy() ? 'vencido' : '')}"><div><div class="name">${esc(x.accion)}</div><div class="sub fecha">${x.hecho ? 'Hecho' : (x.seg ? 'Para el ' + fF(x.seg) : 'Sin fecha')}</div></div>${x.hecho ? '<span class="pill ok">Hecho</span>' : `<button class="paid" data-hecho="${esc(x.id)}">Hecho</button>`}</div>` : ''}
      ${(x.fotos || []).length ? `<h3>Fotos</h3><div class="thumbs">${x.fotos.map((f) => `<div class="thumb">${f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener" style="display:grid;place-items:center;height:100%;font-size:12px;text-align:center">Ver en Drive</a>` : (prev[f.k] ? `<img src="${prev[f.k]}" alt=""><span class="pend">por subir</span>` : '<span class="pend">en otro aparato, por subir</span>')}</div>`).join('')}</div>` : ''}
      ${x.fotosAntes ? `<p class="small">Esta visita tenía ${plural(x.fotosAntes, 'foto', 'fotos')} en la app Visitas (están en su carpeta de Drive).</p>` : ''}
      <div class="actions two" style="margin-top:14px"><button class="btn" id="vdE">Editar</button><button class="btn" id="vdF">Ficha del cliente</button></div>
      <div class="actions"><button class="btn" id="vdT">Nuevo tratamiento para esta finca</button><button class="btn danger" id="vdB">Borrar visita</button></div>`;
    $$('[data-hecho]', body).forEach((b) => { b.onclick = () => marcarHecho(b.dataset.hecho); });
    $('#vdE', body).onclick = () => reopen(() => abrirVisitaForm({ visita: x }));
    $('#vdF', body).onclick = () => reopen(() => abrirFicha(x.cli));
    $('#vdT', body).onclick = () => reopen(() => abrirTratForm({ cli: x.cli, fin: x.fin, cultivo: x.cultivos.length === 1 ? x.cultivos[0].c : '', problema: x.cultivos.flatMap((cv) => Object.keys(cv.plagas || {})).filter((n, i, a) => a.indexOf(n) === i).join(', ') }));
    armDelete($('#vdB', body), async () => {
      commit((s) => { s.visitas = s.visitas.filter((y) => y.id !== id); });
      for (const f of await fotoTodas().catch(() => [])) if (f.vid === id) await fotoDel(f.k).catch(() => {});
      await contarFotos(); closeSheet(); toast('Visita borrada');
    }, 'Borrar visita');
  };
  openSheet('Visita · ' + (v.finNom || ''), '', draw);
  draw();
}

/* ---------- Formulario de tratamiento ---------- */
let ft = null;
const prodVacio = () => ({ nombre: '', tipo: 'otro', dv: '', du: 'L' });
let tareaTrat = null; // tarea de Organización que se cierra al guardar este tratamiento
function abrirTratForm({ cli = '', fin = '', cultivo = '', problema = '', base = null, editar = false } = {}) {
  tareaTrat = null;
  ft = { id: null, fecha: hoy(), cli, cliNuevo: '', fin: fin || '', finTxt: '', cultivo, problema, plazo: '', prods: [prodVacio()], cond: '', obs: '' };
  if (base) {
    ft = { ...ft, finNomPrev: base.finNom || '', cli: base.cli || ft.cli, fin: base.fin || (base.finNom ? '__otra' : ''), finTxt: base.fin ? '' : (base.finNom || ''), cultivo: base.cultivo || '', problema: base.problema || '',
      plazo: base.plazo || '', prods: (base.prods || []).map((p) => ({ ...p })), cond: base.cond || '', obs: base.obs || '' };
    if (!ft.prods.length) ft.prods = [prodVacio()];
    if (editar) { ft.id = base.id; ft.fecha = base.fecha || hoy(); }
  }
  if (ft.fin && ft.fin !== '__otra' && !ft.cli) { const f = AL.finca(state, IX, ft.fin); if (f) ft.cli = f.cli || ''; }
  openSheet(editar ? 'Editar tratamiento' : 'Nuevo tratamiento', '', dibujarTratForm);
  dibujarTratForm();
}
function dibujarTratForm() {
  const body = $('.sheet-body', sheetRoot); if (!body || !ft) return;
  const cliReal = ft.cli && !ft.cli.startsWith('mx:') && ft.cli !== '__nuevo' ? ft.cli : null;
  const fincas = cliReal ? AL.fincasDe(state, IX, cliReal) : [];
  if (ft.fin && ft.fin !== '__otra' && !fincas.some((f) => f.id === ft.fin)) { const f = AL.finca(state, IX, ft.fin); if (f) fincas.push(f); else { ft.finTxt = ft.finTxt || ft.finNomPrev || ''; ft.fin = '__otra'; } }
  const fObj = ft.fin && ft.fin !== '__otra' ? fincas.find((f) => f.id === ft.fin) : null;
  const cultivos = AL.uniq([...(fObj ? fObj.cultivos : []), ...state.cultivos]);
  body.innerHTML = `
    ${state.plantillas.length ? `<label class="fld"><span>Cargar plantilla</span><select id="tfPl"><option value="">— Elegir plantilla —</option>${state.plantillas.map((p, i) => opt(i, p.nombre, false)).join('')}</select></label>` : ''}
    <label class="fld"><span>Cliente</span><select id="tfCli">${opcionesCliente(ft.cli)}</select></label>
    ${ft.cli === '__nuevo' ? `<label class="fld"><span>Nombre del cliente nuevo</span><input type="text" id="tfCliN" autocomplete="off" value="${esc(ft.cliNuevo)}"></label>` : ''}
    <div class="grid2"><label class="fld"><span>Finca / parcela</span><select id="tfFin"><option value="">(sin finca)</option>${fincas.map((f) => opt(f.id, f.nombre, f.id === ft.fin)).join('')}${opt('__otra', 'Otra (escribir)…', ft.fin === '__otra')}</select></label>
    <label class="fld"><span>Fecha</span><input type="date" id="tfFecha" value="${esc(ft.fecha)}"></label></div>
    ${ft.fin === '__otra' ? `<label class="fld"><span>Finca o parcela (texto)</span><input type="text" id="tfFinT" autocomplete="off" value="${esc(ft.finTxt)}"></label>` : ''}
    <label class="fld"><span>Cultivo</span><input type="text" id="tfCult" list="dlCult" autocomplete="off" placeholder="Ej. Limonero Fino 49" value="${esc(ft.cultivo)}"></label>
    <datalist id="dlCult">${cultivos.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
    <label class="fld"><span>Plaga / enfermedad / problema</span><input type="text" id="tfProb" list="dlPlagas" autocomplete="off" placeholder="Ej. Araña roja" value="${esc(ft.problema)}"></label>
    <datalist id="dlPlagas">${state.plagas.map((p) => `<option value="${esc(p.nombre)}">`).join('')}</datalist>
    <label class="fld"><span>Plazo de seguridad</span><input type="text" id="tfPlazo" autocomplete="off" placeholder="Ej. 15 días" value="${esc(ft.plazo)}"></label>
    <p class="hint" id="tfPlazoH" hidden>Según el Registro: el más largo de los productos. Puedes cambiarlo.</p>
    <h3>Productos · dosis /1000 L de caldo</h3>
    <div id="tfProds">${ft.prods.map((p, i) => filaProd(p, i)).join('')}</div>
    <p class="small" id="tfRegF" style="margin:0 2px 10px"></p>
    <div class="actions" style="margin-bottom:14px"><button class="btn" id="tfAddP">+ Añadir producto</button></div>
    <label class="fld"><span>Condiciones de aplicación</span><textarea class="inp" id="tfCond" placeholder="Ej. Aplicar con temperaturas suaves, evitar horas centrales y viento de más de 15 km/h">${esc(ft.cond)}</textarea></label>
    <label class="fld"><span>Observaciones</span><textarea class="inp" id="tfObs" placeholder="Notas para el cliente">${esc(ft.obs)}</textarea></label>
    <div class="actions"><button class="btn primary" id="tfG">${ft.id ? 'Guardar cambios' : 'Guardar y crear imagen'}</button><button class="btn" id="tfV">Vista previa</button></div>
    <details class="more"><summary>Guardar como plantilla</summary>
      <label class="fld" style="margin-top:8px"><span>Nombre de la plantilla</span><input type="text" id="tfPlN" autocomplete="off" placeholder="Ej. Otoño piojo blanco"></label>
      <div class="actions"><button class="btn" id="tfPlG">Guardar plantilla</button></div></details>
    <div id="tfPrev" style="margin-top:14px"></div>`;
  wireTratForm(body);
}
/* Desplegable con los productos del catálogo; «+ Producto nuevo…» deja escribir uno que no esté */
function filaProd(p, i) {
  const cat = state.productos.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const enCat = cat.some((x) => N(x.nombre) === N(p.nombre));
  const nuevo = p.nuevo || (p.nombre && !enCat);
  const sel = nuevo ? '__nuevo' : (cat.find((x) => N(x.nombre) === N(p.nombre)) || {}).nombre || '';
  return `<div class="prod" data-i="${i}"><div class="l1"><span class="num">${i + 1}</span><select data-ps="${i}"><option value="">Elige producto…</option>${cat.map((x) => opt(x.nombre, x.nombre, x.nombre === sel)).join('')}${opt('__nuevo', '+ Producto nuevo…', sel === '__nuevo')}</select><button class="quitar" data-pq="${i}" aria-label="Quitar">×</button></div>
    ${nuevo ? `<input type="text" data-pn="${i}" autocomplete="off" placeholder="Nombre comercial del producto nuevo" value="${esc(p.nombre)}">` : ''}
    <div class="l2"><select data-pt="${i}">${AL.FORM_TYPES.map((t) => opt(t.v, t.label, t.v === p.tipo)).join('')}</select>
    <input type="text" inputmode="decimal" data-pd="${i}" placeholder="Dosis" value="${esc(p.dv)}"><select data-pu="${i}">${AL.UNIDADES.map((u) => opt(u, u, u === AL.unidad(p.du))).join('')}</select></div>${RG.zonas(p, i)}</div>`;
}
function leerTratForm(body) {
  ft.fecha = $('#tfFecha', body).value; ft.cultivo = $('#tfCult', body).value; ft.problema = $('#tfProb', body).value; ft.plazo = $('#tfPlazo', body).value;
  ft.cond = $('#tfCond', body).value; ft.obs = $('#tfObs', body).value;
  const cn = $('#tfCliN', body); if (cn) ft.cliNuevo = cn.value;
  const fn = $('#tfFinT', body); if (fn) ft.finTxt = fn.value;
  ft.prods = ft.prods.map((p, i) => {
    const s = $(`[data-ps="${i}"]`, body).value, inp = $(`[data-pn="${i}"]`, body);
    const nuevo = s === '__nuevo';
    const nombre = nuevo ? (inp ? inp.value.trim() : '') : s, mot = $(`[data-rm="${i}"]`, body);
    // Si sigue siendo el mismo producto, se conserva lo elegido del Registro
    const reg = N(nombre) === N(p.nombre) ? { reg: p.reg, ma: p.ma, com: p.com, uso: p.uso, usoMan: p.usoMan, no: p.no, busca: p.busca, q: p.q, mal: p.mal, mot: mot ? mot.value : p.mot } : {};
    return { ...reg, nombre, nuevo, tipo: $(`[data-pt="${i}"]`, body).value, dv: $(`[data-pd="${i}"]`, body).value.trim(), du: $(`[data-pu="${i}"]`, body).value };
  });
}
function wireTratForm(body) {
  const pl = $('#tfPl', body);
  if (pl) pl.onchange = () => {
    const p = state.plantillas[+pl.value]; if (!p) return;
    leerTratForm(body);
    Object.assign(ft, { cultivo: p.cultivo || ft.cultivo, problema: p.problema || '', plazo: p.plazo || '', cond: p.cond || '', obs: p.obs || '', prods: (p.prods || []).map((x) => ({ ...x })) });
    if (!ft.prods.length) ft.prods = [prodVacio()];
    redrawSheet(); toast('Plantilla «' + p.nombre + '» cargada');
  };
  $('#tfCli', body).onchange = (e) => { leerTratForm(body); ft.cli = e.target.value; ft.fin = ''; ft.finTxt = ''; redrawSheet(); };
  $('#tfFin', body).onchange = (e) => {
    leerTratForm(body); ft.fin = e.target.value;
    const f = ft.fin && ft.fin !== '__otra' ? AL.finca(state, IX, ft.fin) : null;
    if (f && f.cultivos.length === 1 && !ft.cultivo) ft.cultivo = f.cultivos[0];
    redrawSheet();
  };
  $$('[data-ps]', body).forEach((s) => {
    s.onchange = () => {
      const i = +s.dataset.ps;
      if (s.value === '__nuevo') { leerTratForm(body); ft.prods[i].nombre = ''; redrawSheet(); setTimeout(() => { const n = $(`[data-pn="${i}"]`); if (n) n.focus(); }, 30); return; }
      const m = state.productos.find((p) => p.nombre === s.value);
      if (m && m.tipo) $(`[data-pt="${i}"]`, body).value = m.tipo;
      if ($(`[data-pn="${i}"]`, body)) { leerTratForm(body); redrawSheet(); }
    };
  });
  $$('[data-pn]', body).forEach((inp) => {
    inp.onchange = () => {
      const m = state.productos.find((p) => N(p.nombre) === N(inp.value));
      if (m && m.tipo) $(`[data-pt="${inp.dataset.pn}"]`, body).value = m.tipo;
    };
  });
  $$('[data-pq]', body).forEach((b) => { b.onclick = () => { leerTratForm(body); ft.prods.splice(+b.dataset.pq, 1); if (!ft.prods.length) ft.prods = [prodVacio()]; redrawSheet(); }; });
  $('#tfAddP', body).onclick = () => { leerTratForm(body); ft.prods.push(prodVacio()); redrawSheet(); setTimeout(() => { const n = $(`[data-ps="${ft.prods.length - 1}"]`); if (n) n.focus(); }, 30); };
  $('#tfV', body).onclick = () => { leerTratForm(body); const t = tratDesdeForm(state); $('#tfPrev', body).innerHTML = cardHTML(t); $('#tfPrev', body).scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  $('#tfPlG', body).onclick = () => {
    leerTratForm(body);
    const nombre = $('#tfPlN', body).value.trim(); if (!nombre) return toast('Escribe un nombre para la plantilla', true);
    const e = { nombre, cultivo: ft.cultivo.trim(), problema: ft.problema.trim(), plazo: ft.plazo.trim(), cond: ft.cond.trim(), obs: ft.obs.trim(), prods: ft.prods.filter((p) => p.nombre).map((p) => ({ nombre: p.nombre, tipo: p.tipo, dv: p.dv, du: AL.unidad(p.du), ...(p.reg ? { reg: p.reg } : {}), ...(p.uso ? { uso: p.uso } : {}) })) };
    commit((s) => { const i = s.plantillas.findIndex((p) => N(p.nombre) === N(nombre)); if (i > -1) s.plantillas[i] = e; else s.plantillas.push(e); }, { render: false });
    renderAll(); toast('Plantilla guardada');
  };
  $('#tfG', body).onclick = async (e) => {
    const b = e.currentTarget; leerTratForm(body); if (!tratCompleto()) return;
    b.disabled = true;
    try { if (await RG.lista(body)) guardarTrat(); } finally { b.disabled = false; }
  };
  RG.conectar(body);
}
/* Tratamiento a partir del formulario (sin guardar): para la vista previa */
function tratDesdeForm(s) {
  const c = ft.cli && !ft.cli.startsWith('mx:') && ft.cli !== '__nuevo' ? AL.cliente(s, ft.cli) : null;
  const f = ft.fin && ft.fin !== '__otra' ? AL.finca(s, IX, ft.fin) : null;
  return { id: ft.id, fecha: ft.fecha, cli: c ? c.id : null, cliNomTmp: c ? c.nombre : (ft.cli === '__nuevo' ? ft.cliNuevo : (ft.cli.startsWith('mx:') && IX && IX.cli.get(ft.cli.slice(3)) ? IX.cli.get(ft.cli.slice(3)).nombre : '')),
    fin: f ? f.id : null, finNom: f ? f.nombre : ft.finTxt.trim(), cultivo: ft.cultivo.trim(), problema: ft.problema.trim(), plazo: ft.plazo.trim(),
    prods: ft.prods.filter((p) => p.nombre).map((p) => ({ nombre: p.nombre, tipo: p.tipo, dv: p.dv, du: AL.unidad(p.du), ...RG.extra(p) })), cond: ft.cond.trim(), obs: ft.obs.trim() };
}
function tratCompleto() {
  const no = (m) => { toast(m, true); return false; };
  if (!ft.cli) return no('Elige el cliente');
  if (ft.cli === '__nuevo' && !ft.cliNuevo.trim()) return no('Escribe el nombre del cliente nuevo');
  if (!ft.prods.some((p) => p.nombre)) return no('Añade al menos un producto');
  if (ft.prods.some((p) => p.nombre && p.dv && !isFinite(parseNum(p.dv)))) return no('Revisa las dosis: deben ser números (ej. 12,5)');
  return true;
}
function guardarTrat() {
  if (!tratCompleto()) return;
  const extras = ft.prods.filter((p) => p.nombre).map((p) => RG.extra(p));
  const id = ft.id || uid('t');
  const ok = commit((s) => {
    const cli = resolverCliente(s, ft.cli, ft.cliNuevo);
    let fin = ft.fin && ft.fin !== '__otra' ? ft.fin : null, finNom = '';
    if (ft.fin === '__otra' && ft.finTxt.trim()) { fin = AL.buscarFincaCli(s, IX, cli, ft.finTxt); finNom = ft.finTxt.trim(); }
    const f = fin ? AL.finca(s, IX, fin) : null;
    const prods = ft.prods.filter((p) => p.nombre).map((p, i) => ({ nombre: p.nombre, tipo: p.tipo, dv: p.dv, du: AL.unidad(p.du), ...extras[i] }));
    ft.prods.filter((p) => p.nombre).forEach((p, i) => { const pc = AL.asegurarProducto(s, IX, p.nombre, p.tipo, uid); if (pc) { pc.tipo = p.tipo; RG.recordar(pc, p, extras[i]); } });
    const t = { id, fecha: ft.fecha || hoy(), cli, fin: f ? f.id : null, finNom: f ? f.nombre : finNom, cultivo: ft.cultivo.trim(), problema: ft.problema.trim(), plazo: ft.plazo.trim(), prods, cond: ft.cond.trim(), obs: ft.obs.trim(), ts: Date.now() };
    const i = s.trat.findIndex((x) => x.id === id);
    if (i > -1) { t.ts = s.trat[i].ts; t.origen = s.trat[i].origen; s.trat[i] = t; } else s.trat.push(t);
    if (tareaTrat && i < 0) AL.terminarTarea(s, tareaTrat, t.fecha || hoy());
  });
  tareaTrat = null;
  if (!ok) return;
  const editado = !!ft.id;
  ft = null; refreshMx({});
  toast(editado ? 'Tratamiento actualizado' : 'Tratamiento guardado');
  reopen(() => abrirTrat(id, !editado));
}

/* ---------- Tarjeta (imagen para WhatsApp), con el diseño de los planes de abonado ---------- */
function cardHTML(t) {
  const marca = (state.ajustes.marca || '').trim(), logo = state.ajustes.logo || '';
  const cli = t.cliNomTmp || (t.cli ? nomCli(t.cli) : '');
  const prods = AL.ordenMezcla(t.prods);
  const datos = [['CLIENTE', cli], ['FINCA', t.finNom], ['CULTIVO', t.cultivo], ['PROBLEMA', t.problema]].filter((d) => d[1]);
  const dato = ([k, v], i) => `<div class="rt-dato${datos.length % 2 && i === datos.length - 1 ? ' ancho' : ''}"><div class="rt-k">${k}</div><div class="rt-v">${esc(v)}</div></div>`;
  const dosis = (p) => (String(p.dv || '').trim() ? `${esc(String(p.dv).trim())} <span>${esc(AL.unidad(p.du))}</span>` : '');
  return `<div class="rt"><div class="rt-cab"><div class="rt-marca">${logo ? `<img src="${esc(logo)}" alt="${esc(marca)}">` : esc(marca)}</div><div class="rt-der"><div class="rt-tipo">RECOMENDACIÓN DE TRATAMIENTO</div><div class="rt-fecha">${fF(t.fecha)}</div></div></div><div class="rt-banda"></div>
    ${datos.length ? `<div class="rt-datos">${datos.map(dato).join('')}</div>` : ''}
    ${t.plazo ? `<div class="rt-plazo"><span>Plazo de seguridad</span><b>${esc(t.plazo)}</b></div>` : ''}
    ${prods.length ? `<div class="rt-t"><span>ORDEN DE MEZCLA</span><span>DOSIS POR 1000 L</span></div>${prods.map((p, i) => `<div class="rt-fila"><div class="rt-n">${i + 1}</div><div class="rt-p">${esc(p.nombre)}${p.reg ? `<div class="rt-reg">${esc(RG.pie(p))}</div>` : ''}</div><div class="rt-d">${dosis(p)}</div></div>`).join('')}` : ''}
    ${t.cond ? `<div class="rt-t"><span>CONDICIONES DE APLICACIÓN</span></div><div class="rt-caja">${esc(t.cond)}</div>` : ''}
    ${t.obs ? `<div class="rt-t"><span>OBSERVACIONES</span></div><div class="rt-caja">${esc(t.obs)}</div>` : ''}
    <div class="rt-pie">${prods.length ? 'Orden orientativo según tipo de formulación: verifica la compatibilidad en la etiqueta antes de mezclar. ' : ''}${prods.some((p) => p.reg) ? 'Nº de registro: Registro de Productos Fitosanitarios (MAPA). ' : ''}Uso exclusivo del destinatario.</div></div>`;
}
function textoWhatsapp(t) {
  const marca = (state.ajustes.marca || '').trim(), L = [];
  L.push(marca ? `*${marca} — Recomendación de tratamiento*` : '*Recomendación de tratamiento*');
  const cli = t.cli ? nomCli(t.cli) : '';
  if (cli) L.push('Cliente: ' + cli);
  if (t.finNom) L.push('Finca/parcela: ' + t.finNom);
  if (t.cultivo) L.push('Cultivo: ' + t.cultivo);
  if (t.problema) L.push('Problema: ' + t.problema);
  const prods = AL.ordenMezcla(t.prods);
  if (prods.length) { L.push('', '*Orden de mezclado — dosis /1000 L de caldo:*'); prods.forEach((p, i) => L.push(`${i + 1}. ${p.nombre} — ${AL.dosisTxt(p)}${p.reg ? ` (${p.com ? p.com + ', ' : ''}nº registro ${p.reg})` : ''}`)); }
  if (t.plazo) L.push('', '⏳ Plazo de seguridad: ' + t.plazo);
  if (t.cond) L.push('', '*Condiciones de aplicación:*\n' + t.cond);
  if (t.obs) L.push('', '*Observaciones:*\n' + t.obs);
  return L.join('\n');
}
const nombreImagen = (t) => 'recomendacion_' + (nomCli(t.cli) || 'tratamiento').replace(/[^\wáéíóúñü-]+/gi, '_') + '_' + (t.fecha || '') + '.png';
async function crearImagen(t) {
  await cargarScript('vendor/html2canvas.min.js');
  const r = $('#render'); r.innerHTML = cardHTML(t);
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (_) { /* nada */ }
  for (const i of $$('img', r)) { try { await i.decode(); } catch (_) { i.replaceWith(state.ajustes.marca || ''); } } // logo ilegible: sale el nombre
  const canvas = await window.html2canvas(r.firstElementChild, { scale: 3, backgroundColor: null, logging: false });
  r.innerHTML = '';
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  return { blob, url: URL.createObjectURL(blob) };
}

/* ---------- Detalle de un tratamiento ---------- */
async function abrirTrat(id, conImagen = false) {
  const t = state.trat.find((x) => x.id === id); if (!t) return;
  let img = null;
  const draw = () => {
    const x = state.trat.find((y) => y.id === id); if (!x) { closeSheet(); return; }
    const body = $('.sheet-body', sheetRoot);
    body.innerHTML = `${img ? `<div class="imgres"><img src="${img.url}" alt="Recomendación de tratamiento"></div>
        <div class="actions two"><button class="btn primary" id="tdS">Compartir (WhatsApp)</button><button class="btn" id="tdD">Descargar imagen</button></div>
        <p class="small">Si no se comparte directamente, mantén pulsada la imagen y elige «Guardar imagen».</p>`
      : `${cardHTML(x)}<div class="actions"><button class="btn primary" id="tdI">Crear imagen para WhatsApp</button></div>`}
      <div class="actions two" style="margin-top:8px"><button class="btn" id="tdC">Copiar texto</button><button class="btn" id="tdDu">Duplicar</button></div>
      <div class="actions two"><button class="btn" id="tdE">Editar</button><button class="btn" id="tdF">Ficha del cliente</button></div>
      <div class="actions"><button class="btn danger" id="tdB">Borrar tratamiento</button></div>${CUI.bloque(x)}${RG.bloque(x)}`;
    CUI.wireBloque(body, x);
    const gen = $('#tdI', body);
    if (gen) gen.onclick = async () => {
      gen.disabled = true; gen.textContent = 'Creando imagen…';
      try { img = await crearImagen(x); draw(); } catch (e) { console.error(e); toast('No se pudo crear la imagen', true); gen.disabled = false; gen.textContent = 'Crear imagen para WhatsApp'; }
    };
    const sh = $('#tdS', body);
    if (sh) sh.onclick = async () => {
      try {
        const file = new File([img.blob], nombreImagen(x), { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Recomendación de tratamiento' });
        else toast('Este navegador no deja compartir la imagen: descárgala y adjúntala en WhatsApp', true);
      } catch (e) { if (!(e && e.name === 'AbortError')) toast('No se pudo compartir', true); }
    };
    const dl = $('#tdD', body); if (dl) dl.onclick = () => descargar(nombreImagen(x), img.blob);
    $('#tdC', body).onclick = async () => {
      const txt = textoWhatsapp(x);
      try { await navigator.clipboard.writeText(txt); toast('Texto copiado'); }
      catch (_) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('Texto copiado'); } catch (e) { toast('No se pudo copiar', true); } ta.remove(); }
    };
    $('#tdDu', body).onclick = () => reopen(() => abrirTratForm({ base: x }));
    $('#tdE', body).onclick = () => reopen(() => abrirTratForm({ base: x, editar: true }));
    $('#tdF', body).onclick = () => { if (x.cli) reopen(() => abrirFicha(x.cli)); };
    armDelete($('#tdB', body), () => { commit((s) => { s.trat = s.trat.filter((y) => y.id !== id); }); closeSheet(); toast('Tratamiento borrado'); }, 'Borrar tratamiento');
  };
  openSheet('Tratamiento · ' + (t.cli ? nomCli(t.cli) : ''), '', draw);
  draw();
  if (conImagen) { const g = $('#tdI', sheetRoot); if (g) g.click(); }
}

/* ---------- Plantillas ---------- */
function abrirPlantillas() {
  const draw = () => {
    const body = $('.sheet-body', sheetRoot);
    body.innerHTML = state.plantillas.length ? `<div class="list compact">${state.plantillas.map((p, i) => `<div class="mini"><div><div class="name">${esc(p.nombre)}</div><div class="sub">${esc([p.cultivo, p.problema, plural((p.prods || []).length, 'producto', 'productos')].filter(Boolean).join(' · '))}</div></div>
      <div style="display:flex;gap:6px"><button class="paid on" data-pu="${i}">Usar</button><button class="paid" data-pb="${i}">Borrar</button></div></div>`).join('')}</div>
      <p class="small">Para crear una plantilla: rellena un tratamiento y abre «Guardar como plantilla» al final del formulario.</p>`
      : '<div class="empty">No hay plantillas. Rellena un tratamiento y abre «Guardar como plantilla» al final del formulario.</div>';
    $$('[data-pu]', body).forEach((b) => { b.onclick = () => { const p = state.plantillas[+b.dataset.pu]; reopen(() => abrirTratForm({ base: p })); }; });
    $$('[data-pb]', body).forEach((b) => {
      let armed = false;
      b.onclick = () => { if (!armed) { armed = true; b.textContent = '¿Seguro?'; b.classList.add('on'); setTimeout(() => { armed = false; b.textContent = 'Borrar'; b.classList.remove('on'); }, 3000); return; }
        commit((s) => { s.plantillas.splice(+b.dataset.pb, 1); }); draw(); toast('Plantilla borrada'); };
    });
  };
  openSheet('Plantillas de tratamiento', '', draw); draw();
}

/* ---------- Catálogo de productos de tratamiento ---------- */
function abrirProductos() {
  const draw = () => {
    const body = $('.sheet-body', sheetRoot);
    const L = state.productos.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    body.innerHTML = `<p class="small" style="margin-top:0">Tus productos para las recomendaciones, con su formulación (para el orden de mezcla). Cada uno queda ligado a su ficha del maestro de productos cuando existe; si no está allí, no pasa nada.</p>
      ${L.length ? `<div class="list compact">${L.map((p) => `<button class="mini" data-pe="${esc(p.id)}"><div><div class="name">${esc(p.nombre)}</div><div class="sub">${esc(AL.formInfo(p.tipo).label)}${p.reg ? ' · ' + (p.reg === 'no' ? 'no es fitosanitario' : esc(p.reg)) : ''}</div></div><div class="side">${p.mid ? esc(p.mid) : 'sin enlazar'}</div></button>`).join('')}</div>` : '<div class="empty">Aún no hay productos. Se añaden solos al guardar tratamientos.</div>'}`;
    $$('[data-pe]', body).forEach((b) => { b.onclick = () => reopen(() => editarProducto(b.dataset.pe)); });
  };
  openSheet('Productos de tratamiento', '', draw); draw();
}
function editarProducto(id) {
  const p = state.productos.find((x) => x.id === id); if (!p) return;
  const prods = IX ? [...IX.prod.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) : [];
  const body = openSheet('Producto', `
    <label class="fld"><span>Nombre</span><input type="text" id="peN" value="${esc(p.nombre)}" autocomplete="off"></label>
    <label class="fld"><span>Formulación</span><select id="peT">${AL.FORM_TYPES.map((t) => opt(t.v, t.label, t.v === p.tipo)).join('')}</select></label>
    <label class="fld"><span>Nº de registro (vacío: se busca solo · «no»: no es fitosanitario)</span><input type="text" id="peR" value="${esc(p.reg || '')}" autocomplete="off" placeholder="Ej. ES-00750"></label>
    <label class="fld"><span>Ficha del maestro de productos</span><select id="peM"><option value="">(sin enlazar)</option>${prods.map((m) => opt(m.id, m.nombre + ' · ' + m.id + (m.categoria ? ' · ' + m.categoria : ''), m.id === p.mid)).join('')}</select></label>
    <p class="hint">${IX ? 'Los tratamientos ya guardados mantienen el nombre con que se hicieron.' : 'Conecta los maestros para poder enlazarlo.'}</p>
    <div class="actions"><button class="btn primary" id="peG">Guardar</button><button class="btn danger" id="peB">Quitar del catálogo</button></div>`);
  $('#peG', body).onclick = async () => {
    const nombre = $('#peN', body).value.trim(); if (!nombre) return toast('Falta el nombre', true);
    let reg = $('#peR', body).value.trim(), ma = p.ma || '';
    if (N(reg) === 'no') { reg = 'no'; ma = ''; }
    else if (reg !== (p.reg || '')) {
      ma = '';
      if (reg) { if (!(await RG.asegurar())) return toast('Hace falta conexión para comprobar el nº de registro', true); const g = GAIA.producto(reg) || GAIA.producto('ES-' + reg.padStart(5, '0')); if (!g) return toast('Ese nº no está en el Registro', true); reg = g.reg; ma = GAIA.conMateria(g); }
    }
    if (state.productos.some((x) => x.id !== id && N(x.nombre) === N(nombre))) return toast('Ya hay un producto con ese nombre', true);
    commit((s) => { const x = s.productos.find((y) => y.id === id); x.nombre = nombre; x.tipo = $('#peT', body).value; x.mid = $('#peM', body).value || null; if (reg) x.reg = reg; else delete x.reg; if (reg && ma) x.ma = ma; else delete x.ma; if (reg !== p.reg) delete x.com; });
    toast('Producto guardado'); reopen(abrirProductos);
  };
  armDelete($('#peB', body), () => { commit((s) => { s.productos = s.productos.filter((y) => y.id !== id); }); toast('Quitado del catálogo'); reopen(abrirProductos); }, 'Quitar del catálogo');
}

/* ---------- Excel de tratamientos ---------- */
async function exportarExcel(items, etiqueta) {
  if (!items.length) return toast('No hay tratamientos para exportar', true);
  try {
    await cargarScript('vendor/xlsx.mini.min.js');
    const serial = (f) => { if (!f) return ''; const [y, m, d] = f.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000) + 25569; };
    const cab = ['Fecha', 'Cliente', 'Finca', 'Cultivo', 'Problema', 'Plazo de seguridad', 'Nº mezcla', 'Producto', 'Formulación', 'Dosis /1000 L', 'Unidad', 'Condiciones de aplicación', 'Observaciones', 'Nº registro', 'Materia activa'];
    const filas = [cab];
    const orden = items.slice().sort((a, b) => nomCli(a.cli).localeCompare(nomCli(b.cli), 'es') || (b.fecha || '').localeCompare(a.fecha || ''));
    for (const t of orden) {
      const base = [serial(t.fecha), t.cli ? nomCli(t.cli) : '', t.finNom || '', t.cultivo || '', t.problema || '', t.plazo || ''];
      const cola = [t.cond || '', t.obs || ''];
      const prods = AL.ordenMezcla(t.prods);
      if (!prods.length) filas.push([...base, '', '', '', '', '', ...cola]);
      prods.forEach((p, i) => { const n = parseNum(p.dv); filas.push([...base, i + 1, p.nombre, AL.formInfo(p.tipo).label, isFinite(n) ? n : (p.dv || ''), AL.unidad(p.du), ...cola, p.reg || '', p.ma || '']); });
    }
    const ws = XLSX.utils.aoa_to_sheet(filas);
    for (let r = 1; r < filas.length; r++) { const c = ws[XLSX.utils.encode_cell({ r, c: 0 })]; if (c && typeof c.v === 'number') c.z = 'dd/mm/yyyy'; }
    ws['!cols'] = [12, 22, 18, 18, 20, 16, 10, 26, 30, 14, 8, 45, 45, 13, 28].map((w) => ({ wch: w }));
    ws['!autofilter'] = { ref: ws['!ref'] };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Tratamientos');
    const datos = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const slug = String(etiqueta || 'todos').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'todos';
    descargar('tratamientos-' + slug + '-' + hoy() + '.xlsx', new Blob([datos], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    toast('Excel descargado (' + plural(orden.length, 'tratamiento', 'tratamientos') + ')');
  } catch (e) { console.error(e); toast('No se pudo crear el Excel', true); }
}

/* ---------- Clientes nuevos en Asesor ---------- */
function abrirNuevoCliente() {
  const usados = new Set(state.clientes.filter((c) => c.ases).map((c) => c.mid).filter(Boolean));
  const ocultos = state.clientes.filter((c) => !c.ases).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const otros = IX ? [...IX.cli.values()].filter((m) => !usados.has(m.id) && !state.clientes.some((c) => c.mid === m.id) && !MX.deBaja(m) && N(m.tipo) !== 'proveedor').sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) : [];
  const body = openSheet('Añadir cliente a Asesor', `
    <label class="fld"><span>Cliente del maestro</span><select id="ncS"><option value="">Elige…</option>${ocultos.map((c) => opt(c.id, c.nombre + ' (oculto)', false)).join('')}${otros.map((m) => opt('mx:' + m.id, m.nombre, false)).join('')}</select></label>
    <div class="actions"><button class="btn primary" id="ncG">Añadir</button></div>
    <div class="sep"></div>
    <label class="fld"><span>¿No está en el maestro? Cliente nuevo</span><input type="text" id="ncN" autocomplete="off" placeholder="Nombre"></label>
    <p class="hint">Se dará de alta en el maestro de clientes con el servicio «Asesoría» (queda en amarillo para revisarlo).</p>
    <div class="actions"><button class="btn" id="ncA">Crear cliente nuevo</button></div>`);
  const fin = (val, nombre) => {
    let id = null;
    if (commit((s) => { id = resolverCliente(s, val, nombre); })) { toast('Cliente añadido'); refreshMx({}); reopen(() => abrirFicha(id)); }
  };
  $('#ncG', body).onclick = () => { const v = $('#ncS', body).value; if (!v) return toast('Elige un cliente', true); fin(v); };
  $('#ncA', body).onclick = () => { const n = $('#ncN', body).value.trim(); if (!n) return toast('Escribe el nombre', true); fin('__nuevo', n); };
}
function abrirAnadirAnio() {
  const y = ui.year, t = state.años[y] || {};
  const L = AL.delAsesor(state).filter((c) => !t[c.id]);
  if (!L.length) return toast('Todos los clientes de Asesor ya están en ' + y);
  const body = openSheet('Añadir a planes y cobros ' + y, `<label class="fld"><span>Cliente</span><select id="aaS"><option value="">Elige…</option>${L.map((c) => opt(c.id, c.nombre, false)).join('')}</select></label>
    <div class="actions"><button class="btn primary" id="aaG">Seguir</button></div>`);
  $('#aaG', body).onclick = () => { const id = $('#aaS', body).value; if (!id) return toast('Elige un cliente', true); reopen(() => abrirPlanCobro(id, y)); };
}

/* ---------- Ajustes ---------- */
function abrirAjustes() {
  const draw = () => {
    const body = $('.sheet-body', sheetRoot);
    const sinCli = state.clientes.filter((c) => !c.mid && !state.mxPend.some((p) => p.tipo === 'cliente' && p.ref === c.id));
    const sinFin = state.fincasNuevas.filter((f) => !state.mxPend.some((p) => p.tipo === 'finca' && p.ref === f.id));
    const imp = state.importes || {};
    body.innerHTML = `
      <h3 style="margin-top:4px">Maestros (clientes, fincas y productos)</h3><div id="mxBox"></div>
      <h3>Tus aparatos (hoja «Asesor») y fotos</h3><div id="syBox"></div>
      <h3>Planes de abonado (marcar enviados)</h3><div id="paBox"></div>
      <h3>Tiempo para tratamientos</h3>
      <p class="small">La previsión de AEMET llega a través del script de la hoja «Asesor», que guarda tu clave de AEMET (ver README, «Tiempo»).</p>
      <label class="inline-set">Horas sin lluvia después de tratar <input type="text" inputmode="numeric" id="ajTmLl" value="${esc(tm.horasLluvia)}"></label>
      <p class="hint">Ponlas según la etiqueta del producto que uses más a menudo. Se aplican a todas las horas de la pestaña Tiempo.</p>
      <h3>Traer datos de las apps antiguas</h3>
      <p class="small">En cada app antigua pulsa «Descargar copia» o «Exportar copia (.json)» y elige aquí los archivos (puedes elegir los tres a la vez). No se borra nada: lo que ya esté no se duplica.</p>
      <div class="box"><div><span>Visitas</span><b>${imp.visitas ? 'traída ' + fF(imp.visitas.slice(0, 10)) : '—'}</b></div><div><span>Generador de tratamientos</span><b>${imp.generador ? 'traída ' + fF(imp.generador.slice(0, 10)) : '—'}</b></div><div><span>Clientes</span><b>${imp.clientes ? 'traída ' + fF(imp.clientes.slice(0, 10)) : '—'}</b></div></div>
      <label class="filebtn" style="width:100%;margin-bottom:14px">📂 Elegir copias de las apps antiguas<input type="file" id="ajImp" accept=".json,application/json,text/plain" multiple></label>
      <div id="ajImpRes">${ultimoImport}</div>
      <h3>Enlaces con el maestro</h3>
      <div class="box"><div><span>Clientes sin enlazar</span><b>${sinCli.length}</b></div><div><span>Fincas nuevas sin dar de alta</span><b>${sinFin.length}</b></div><div><span>Altas pendientes de enviar</span><b>${state.mxPend.length}</b></div></div>
      <div class="actions"><button class="btn" id="ajSin">Revisar enlaces</button></div>
      <h3>Recomendaciones de tratamiento</h3>
      <label class="fld"><span>Marca / firma de la tarjeta</span><input type="text" id="ajMarca" value="${esc(state.ajustes.marca || '')}" placeholder="FG Agro"></label>
      ${state.ajustes.logo ? `<div class="ajlogo"><img src="${esc(state.ajustes.logo)}" alt="Logo de la recomendación"></div>` : '<p class="small">Sin logo: en la imagen sale el nombre de arriba.</p>'}
      <div class="actions${state.ajustes.logo ? ' two' : ''}"><label class="btn" style="display:grid;place-items:center">${state.ajustes.logo ? 'Cambiar logo' : 'Elegir logo'}<input type="file" id="ajLogo" accept="image/*" hidden></label>${state.ajustes.logo ? '<button class="btn" id="ajLogoQ">Quitar logo</button>' : ''}</div>
      <div class="actions two"><button class="btn" id="ajProd">Productos (${state.productos.length})</button><button class="btn" id="ajPlant">Plantillas (${state.plantillas.length})</button></div>
      <h3>Informes en PDF</h3>
      <p class="small">La cabecera lleva la marca de arriba. Estos datos salen al pie de cada página (si los dejas vacíos, no sale nada).</p>
      <label class="fld"><span>Nombre</span><input type="text" id="ajInfT" autocomplete="off" value="${esc(state.ajustes.infTitular || '')}" placeholder="Ej. Francis Gabarrón · Ingeniero técnico agrícola"></label>
      <div class="grid2"><label class="fld"><span>Teléfono</span><input type="text" inputmode="tel" id="ajInfTel" autocomplete="off" value="${esc(state.ajustes.infTelefono || '')}"></label>
      <label class="fld"><span>Correo</span><input type="text" inputmode="email" id="ajInfMail" autocomplete="off" value="${esc(state.ajustes.infEmail || '')}"></label></div>
      <label class="fld"><span>Nota al pie del extracto de deuda</span><input type="text" id="ajInfNota" autocomplete="off" value="${esc(state.ajustes.notaExtracto != null ? state.ajustes.notaExtracto : 'Importes sin IVA.')}"></label>
      <h3>Frecuencia de visita (días entre visitas)</h3>
      <div class="grid3">${AL.MC.map((n, i) => `<label class="fld"><span>${n}</span><input type="text" inputmode="numeric" data-dia="${i + 1}" value="${esc(state.ajustes.dias[i + 1])}"></label>`).join('')}</div>
      <h3>Listas</h3>
      <label class="fld"><span>Cultivos (uno por línea)</span><textarea class="inp" id="ajCult" rows="5">${esc(state.cultivos.join('\n'))}</textarea></label>
      <label class="fld"><span>Estados fenológicos (uno por línea, en el orden en que quieras verlos)</span><textarea class="inp" id="ajFen" rows="5">${esc(state.fenologias.map((f) => f.nombre).join('\n'))}</textarea></label>
      <label class="fld"><span>Plagas y enfermedades (una por línea)</span><textarea class="inp" id="ajPlag" rows="6">${esc(state.plagas.map((p) => p.nombre).join('\n'))}</textarea></label>
      <div class="actions"><button class="btn primary" id="ajListas">Guardar frecuencia y listas</button></div>
      <h3>Copia de seguridad en archivo</h3>
      <p class="small">Guarda en un archivo todos los datos de Asesor (sin las fotos por subir). ${state.ajustes.ultimaCopia ? 'Última: ' + fF(state.ajustes.ultimaCopia.slice(0, 10)) + '.' : 'Aún no has hecho ninguna.'}</p>
      <div class="actions two"><button class="btn" id="ajExp">Descargar copia</button><label class="btn" style="display:grid;place-items:center">Restaurar copia<input type="file" id="ajRes" accept=".json,application/json" hidden></label></div>
      <p class="small" style="text-align:center;margin-top:18px">Asesor ${APP_VERSION} · FG Agro</p>`;
    drawMx($('#mxBox', body)); drawSync($('#syBox', body)); drawPa($('#paBox', body));
    $('#ajImp', body).onchange = (e) => importarArchivos(Array.from(e.target.files || []), $('#ajImpRes', body));
    $('#ajSin', body).onclick = () => reopen(abrirSinEnlazar);
    $('#ajTmLl', body).onchange = (e) => {
      const n = Math.round(parseNum(e.target.value));
      if (!(n >= 1 && n <= 48)) { e.target.value = tm.horasLluvia; return toast('Pon entre 1 y 48 horas', true); }
      tm.horasLluvia = n; saveTm(); renderAll(); toast('Guardado');
    };
    $('#ajMarca', body).onchange = (e) => commit((s) => { s.ajustes.marca = e.target.value.trim(); });
    $('#ajLogo', body).onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      let logo; try { logo = await comprimirLogo(f); } catch (_) { return toast('Esa imagen no se pudo leer', true); }
      if (commit((s) => { s.ajustes.logo = logo; }, { render: false })) { redrawSheet(); toast('Logo guardado'); }
    };
    const lq = $('#ajLogoQ', body);
    if (lq) lq.onclick = () => { commit((s) => { s.ajustes.logo = ''; }, { render: false }); redrawSheet(); toast('Logo quitado'); };
    [['#ajInfT', 'infTitular'], ['#ajInfTel', 'infTelefono'], ['#ajInfMail', 'infEmail'], ['#ajInfNota', 'notaExtracto']].forEach(([sel, k]) => { $(sel, body).onchange = (e) => { commit((s) => { s.ajustes[k] = e.target.value.trim(); }, { render: false }); toast('Guardado'); }; });
    $('#ajProd', body).onclick = () => reopen(abrirProductos);
    $('#ajPlant', body).onclick = () => reopen(abrirPlantillas);
    $('#ajListas', body).onclick = () => {
      const lineas = (id) => AL.uniq($(id, body).value.split('\n').map(AL.limpiar));
      commit((s) => {
        $$('[data-dia]', body).forEach((i) => { const n = Math.round(parseNum(i.value)); if (n > 0) s.ajustes.dias[i.dataset.dia] = n; });
        s.cultivos = lineas('#ajCult');
        s.fenologias = lineas('#ajFen').map((n) => { const o = s.fenologias.find((f) => N(f.nombre) === N(n)); return { nombre: n, usos: o ? o.usos : 0 }; });
        s.plagas = lineas('#ajPlag').map((n) => { const o = s.plagas.find((p) => N(p.nombre) === N(n)); return { nombre: n, usos: o ? o.usos : {} }; });
      });
      toast('Guardado'); redrawSheet();
    };
    $('#ajExp', body).onclick = async () => { if (await guardarCopiaArchivo()) redrawSheet(); };
    $('#ajRes', body).onchange = (e) => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const d = AL.detectarCopia(JSON.parse(rd.result));
          if (!d || d.tipo !== 'asesor' || !AL.valido(d.datos)) throw new Error('formato');
          if (!confirm(`Se sustituyen los datos de este aparato por los del archivo (${d.datos.visitas.length} visitas, ${d.datos.trat.length} tratamientos, ${d.datos.clientes.length} clientes)${syncOn() ? ' y, al juntar con la hoja, también en tus otros aparatos' : ''}. ¿Continuar?`)) return;
          state = AL.migrar(d.datos); persist(); renderAll(); redrawSheet(); toast('Copia restaurada');
        } catch (_) { toast('Ese archivo no es una copia de Asesor. Las copias de las apps antiguas se traen en «Traer datos de las apps antiguas».', true); }
      };
      rd.readAsText(f);
    };
  };
  openSheet('Ajustes', '', draw); draw();
}

function drawMx(box) {
  if (mxOn()) {
    box.innerHTML = `<p class="small" id="mxLine">${esc(mxStatusText())}</p>
      <div class="actions two"><button class="btn primary" id="mxNow">Actualizar ahora</button><button class="btn" id="mxOff">Desconectar</button></div>`;
    $('#mxNow', box).onclick = () => refreshMx({ manual: true });
    $('#mxOff', box).onclick = () => { if (!confirm('¿Desconectar los maestros en este aparato? Lo enlazado se conserva, pero dejarás de ver las fincas hasta volver a conectarlos.')) return; mx = { ...mx, url: '', clave: '', lastError: '', apagado: true }; saveMx(); renderStatus(); drawMx(box); };
  } else {
    box.innerHTML = `<p class="small">Clientes, fincas y cultivos salen del maestro de Drive (Apps › Maestros). Es el mismo script y la misma clave que en Ventas, Gestión fincas y AgroServicios.</p>
      <label class="fld"><span>Dirección del script de maestros (termina en /exec)</span><input id="mxU" type="url" value="${esc(mx.url)}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
      <label class="fld"><span>Clave</span><input id="mxK" type="password" value="${esc(mx.clave)}" autocomplete="off"></label>
      <div class="actions"><button class="btn primary" id="mxOn">Probar y conectar</button></div>`;
    $('#mxOn', box).onclick = async () => {
      const url = $('#mxU', box).value.trim(), clave = $('#mxK', box).value.trim();
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/\s]+\/exec\/?$/.test(url)) return toast('La dirección debe ser la del script y terminar en /exec', true);
      if (!clave) return toast('Escribe la clave', true);
      try {
        const r = await postScript(url, clave, 'ping');
        if (!r.ok) throw new Error(mxErr(r, 'El script no responde'));
        mx = { ...mx, url, clave, lastError: '', apagado: false }; saveMx(); guardarConex(); toast('Maestros conectados');
        await refreshMx({ manual: true });
      } catch (e) { toast(e.message || 'No se pudo conectar', true); }
    };
  }
}
function drawSync(box) {
  if (syncOn()) {
    box.innerHTML = `<p class="small" id="syncLine">${esc(syncStatusText())}</p>
      <p class="small" id="calLine">${esc(calStatusText())}</p>
      <p class="small">Tus aparatos (móvil, tablet y ordenador) comparten los datos a través de la hoja «Asesor»: cada cambio se envía solo y cada pocos minutos se recogen los de los otros aparatos. Si cambias lo mismo en dos sitios, se queda el cambio más reciente. Sin conexión todo sigue funcionando y se junta al volver. Las fotos van a la carpeta «Fotos de visitas», junto a la hoja.</p>
      <div class="actions"><button class="btn primary" id="syNow">Juntar ahora</button><button class="btn" id="syRes">Volver a la copia de la hoja…</button><button class="btn danger" id="syOff">Desconectar este aparato</button></div>`;
    $('#syNow', box).onclick = () => { if (!navigator.onLine) return toast('Sin conexión: se juntará al volver', true); sync.lastError = ''; clearTimeout(syncTimer); runSync(); };
    $('#syRes', box).onclick = async () => {
      try {
        const b = await callSync('bajar');
        if (!b.ok) throw new Error(errSync(b, 'No se pudo leer la copia'));
        if (!b.estado) throw new Error('La hoja todavía no tiene copia');
        const s = JSON.parse(b.estado);
        if (!AL.valido(s)) throw new Error('La copia de la hoja no es válida');
        if (!confirm(`Se descartan los datos de este aparato y se usa la copia de la hoja (${s.visitas.length} visitas, ${s.trat.length} tratamientos, guardada ${haceTxt(b.fecha)}). Lo que este aparato no haya enviado se pierde. ¿Continuar?`)) return;
        state = AL.migrar(s); AL.prepararSellos(state, 0); prevSnap = structuredClone(state);
        await dbSet('state', state); ultimoRemoto = AL.huella(AL.migrar(s)); sync.dirty = false; saveSync();
        aplicarConex(); renderAll(); redrawSheet(); toast('Usando la copia de la hoja');
      } catch (e) { toast(e.message || 'No se pudo leer la hoja', true); }
    };
    $('#syOff', box).onclick = () => {
      if (sync.dirty && !confirm('Este aparato tiene cambios sin enviar a la hoja. Si lo desconectas no llegarán a tus otros aparatos. ¿Desconectar?')) return;
      sync.enabled = false; sync.dirty = false; sync.lastError = ''; saveSync(); renderStatus(); drawSync(box); toast('Este aparato ya no se junta con la hoja');
    };
  } else {
    box.innerHTML = `<p class="small">Con la hoja «Asesor» de tu Drive, este aparato comparte los datos con tus otros aparatos (móvil, tablet y ordenador) y las fotos se suben a Drive. Se configura una vez con el script que se explica en el README; en cada aparato nuevo basta con la dirección y la clave del script.</p>
      <label class="fld"><span>Dirección del script (termina en /exec)</span><input id="syU" type="url" value="${esc(sync.url)}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
      <label class="fld"><span>Clave</span><input id="syK" type="password" value="${esc(sync.clave)}" autocomplete="off"></label>
      <div class="actions"><button class="btn primary" id="syOn">Probar y conectar</button></div>`;
    $('#syOn', box).onclick = () => activarSync($('#syU', box).value.trim(), $('#syK', box).value.trim(), box);
  }
}
async function activarSync(url, clave, box) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/\s]+\/exec\/?$/.test(url)) return toast('La dirección debe ser la del script y terminar en /exec', true);
  if (!clave) return toast('Escribe la clave', true);
  const prev = { ...sync };
  sync.url = url; sync.clave = clave;
  const fin = () => { sync.enabled = true; sync.dirty = true; sync.lastError = ''; sync.lastPull = null; syncRev++; saveSync(); renderStatus(); drawSync(box); runSync(); toast('Conectado con la hoja «Asesor»'); };
  try {
    const ping = await callSync('ping');
    if (!ping.ok) throw new Error(errSync(ping, 'El script no responde'));
    const b = await callSync('bajar');
    if (!b.ok) throw new Error(errSync(b, 'No se pudo leer la hoja'));
    if (b.estado) {
      let info = null; try { info = JSON.parse(b.estado); } catch (_) { /* nada */ }
      const ok = AL.valido(info);
      if (!ok) throw new Error('La copia de la hoja no es válida');
      const nuevo = AL.virgen(state);
      box.innerHTML = `<p><b>La hoja ya tiene datos</b> (${plural(info.visitas.length, 'visita', 'visitas')}, ${plural(info.trat.length, 'tratamiento', 'tratamientos')} y ${plural((info.clientes || []).length, 'cliente', 'clientes')}; guardados ${esc(haceTxt(b.fecha))}).</p>
        <p class="small">${nuevo ? 'Este aparato está vacío: se cargará todo lo de la hoja, también las conexiones con los maestros y con Planes de abonado.' : 'Se juntarán con los de este aparato: no se borra nada y, si un mismo dato está distinto, se queda el cambio más reciente.'}</p>
        <div class="actions"><button class="btn primary" id="syJun">${nuevo ? 'Cargar y conectar' : 'Juntar y conectar'}</button><button class="btn" id="syCan">Cancelar</button></div>`;
      $('#syJun', box).onclick = fin;
      $('#syCan', box).onclick = () => { sync = prev; drawSync(box); };
      return;
    }
    fin();
  } catch (e) { sync = prev; toast(e.message || 'No se pudo conectar', true); }
}

/* ---------- Importar las apps antiguas ---------- */
let ultimoImport = '';
async function importarArchivos(files, out) {
  if (!files.length) return;
  if (mxOn() && !IX) await refreshMx({});
  if (!IX && !confirm('Los maestros no están conectados: los clientes y fincas no se podrán enlazar ahora (podrás hacerlo después en «Revisar enlaces»). ¿Seguir?')) return;
  const lineas = [];
  for (const f of files) {
    let d;
    try { d = AL.detectarCopia(JSON.parse(await f.text())); } catch (_) { d = null; }
    if (!d || d.tipo === 'asesor') { lineas.push(`<div><span>${esc(f.name)}</span><b class="neg">${d ? 'es una copia de Asesor: usa «Restaurar copia»' : 'no es una copia válida'}</b></div>`); continue; }
    let res = null;
    commit((s) => {
      const fn = { visitas: AL.importarVisitas, generador: AL.importarGenerador, clientes: AL.importarClientes }[d.tipo];
      res = fn(s, IX, d.datos, uid);
      s.importes[d.tipo] = new Date().toISOString();
    });
    const t = { visitas: 'Visitas', generador: 'Generador', clientes: 'Clientes' }[d.tipo];
    const partes = [];
    if (res.visitas) partes.push(plural(res.visitas, 'visita', 'visitas'));
    if (res.tratamientos) partes.push(plural(res.tratamientos, 'tratamiento', 'tratamientos'));
    if (res.plantillas) partes.push(plural(res.plantillas, 'plantilla', 'plantillas'));
    if (res.productos) partes.push(plural(res.productos, 'producto', 'productos'));
    if (res.filasAnio) partes.push(plural(res.filasAnio, 'fila de planes y cobros', 'filas de planes y cobros'));
    if (res.clientesNuevos) partes.push(plural(res.clientesNuevos, 'cliente', 'clientes'));
    if (res.fincasNuevas) partes.push(plural(res.fincasNuevas, 'finca sin maestro', 'fincas sin maestro'));
    if (res.saltadas) partes.push(res.saltadas + ' ya estaban');
    lineas.push(`<div><span>${t}</span><b>${esc(partes.join(' · ') || 'nada nuevo')}</b></div>`);
    if (res.sinEnlazar.size) lineas.push(`<div><span>Sin enlazar</span><b>${esc([...res.sinEnlazar].join(', '))}</b></div>`);
  }
  // Los cultivos que faltan en el maestro se piden solos
  commit((s) => {
    for (const fid of Object.keys(s.cultivosExtra)) {
      const m = IX && IX.fin.get(fid);
      if (m) pedirAlta(s, 'cultivo', fid, { nombre: m.nombre, clienteId: m.clienteId, clienteNombre: '', cultivos: AL.uniq([...(m.cultivos || []), ...s.cultivosExtra[fid]]) });
    }
  }, { render: true });
  ultimoImport = `<div class="box">${lineas.join('')}</div><p class="small">Si hay clientes o fincas sin enlazar, pulsa «Revisar enlaces».</p>`;
  if (out && out.isConnected) out.innerHTML = ultimoImport;
  redrawSheet();
  refreshMx({});
}

/* ---------- Revisar enlaces con el maestro ---------- */
function abrirSinEnlazar() {
  const draw = () => {
    const body = $('.sheet-body', sheetRoot);
    const sinCli = state.clientes.filter((c) => !c.mid).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const fins = state.fincasNuevas.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const pend = (tipo, ref) => state.mxPend.some((p) => p.tipo === tipo && p.ref === ref);
    body.innerHTML = `${!IX ? '<div class="okline warn">Conecta los maestros para poder enlazar.</div>' : ''}
      <h3 style="margin-top:4px">Clientes sin enlazar (${sinCli.length})</h3>
      ${sinCli.length ? `<div class="list compact">${sinCli.map((c) => `<div class="mini"><div><div class="name">${esc(c.nombre)}</div><div class="sub">${pend('cliente', c.id) ? 'Alta pedida al maestro' : 'Sin ficha en el maestro'}</div></div><button class="paid on" data-ec="${esc(c.id)}">Enlazar</button></div>`).join('')}</div>` : '<div class="okline">✓ Todos los clientes están enlazados</div>'}
      <h3>Fincas que no están en el maestro (${fins.length})</h3>
      ${fins.length ? fins.map((f) => {
        const c = AL.cliente(state, f.cli);
        const ops = c && c.mid && IX ? [...IX.fin.values()].filter((m) => m.clienteId === c.mid) : [];
        return `<div class="trow"><div class="name">${esc(f.nombre)}</div><div class="sub">${esc(c ? c.nombre : '')} · ${esc((f.cultivos || []).join(', ') || 'sin cultivos')}${pend('finca', f.id) ? ' · alta pedida' : ''}</div>
          ${ops.length ? `<select data-ef="${esc(f.id)}"><option value="">Es la misma que…</option>${ops.map((m) => opt(m.id, m.nombre + ' · ' + m.id, false)).join('')}</select>` : ''}
          <div class="actions two">${ops.length ? `<button class="btn" data-efg="${esc(f.id)}">Enlazar</button>` : '<span></span>'}<button class="btn" data-efa="${esc(f.id)}" ${pend('finca', f.id) ? 'disabled' : ''}>Dar de alta</button></div></div>`;
      }).join('<div style="height:8px"></div>') : '<div class="okline">✓ Todas las fincas están en el maestro</div>'}
      <h3>Altas pendientes de enviar (${state.mxPend.length})</h3>
      ${state.mxPend.length ? `<p class="small">Se envían solas al haber conexión. Las fincas esperan a que su cliente tenga ficha en el maestro.</p><div class="actions"><button class="btn" id="seNow">Enviar ahora</button></div>` : '<p class="small">Ninguna.</p>'}`;
    $$('[data-ec]', body).forEach((b) => { b.onclick = () => reopen(() => abrirEnlazarCliente(b.dataset.ec, abrirSinEnlazar)); });
    $$('[data-efg]', body).forEach((b) => {
      b.onclick = () => {
        const fid = b.dataset.efg, mid = $(`[data-ef="${CSS.escape(fid)}"]`, body).value;
        if (!mid) return toast('Elige la finca del maestro', true);
        const m = IX.fin.get(mid);
        commit((s) => { AL.cambiarFinca(s, fid, mid, m.nombre); }); toast('Finca enlazada'); draw();
      };
    });
    $$('[data-efa]', body).forEach((b) => { b.onclick = () => { if (!mxOn()) return toast('Conecta primero los maestros', true); commit((s) => pedirAlta(s, 'finca', b.dataset.efa, {})); toast('Alta pedida'); refreshMx({}); draw(); }; });
    const sn = $('#seNow', body); if (sn) sn.onclick = () => refreshMx({ manual: true });
  };
  openSheet('Revisar enlaces', '', draw); draw();
}

/* ----- Tiempo para tratamientos (1.6.0) -----
   Previsión horaria de AEMET del municipio y último dato de la estación de AEMET más cercana, pedidos a través del
   script de la hoja «Asesor» (que guarda la clave de AEMET). Se interpretan con tiempo.js (umbrales de la guía) y
   se guardan en el aparato para verlos sin conexión. */
let tm = { lugar: 'mula', franja: 'ahora', horasLluvia: TM.HORAS_LLUVIA, datos: {}, cargando: false, error: '' };
const TM_VIGENTE = 30 * 60000;
const TM_CLASE = ['ok', 'prec', 'mal'];
const tmLugar = () => TM.LUGARES.find((l) => l.id === tm.lugar) || TM.LUGARES[0];
const tiempoAlDia = () => { const d = tm.datos[tm.lugar]; return !!(d && Date.now() - new Date(d.cargado).getTime() < TM_VIGENTE); };
function saveTm() { dbSet('tiempo', { lugar: tm.lugar, horasLluvia: tm.horasLluvia, datos: tm.datos }).catch(() => {}); }
async function cargarTiempo({ manual = false } = {}) {
  if (tm.cargando) return;
  if (!(sync.url && sync.clave)) {
    tm.error = 'Conecta la hoja «Asesor» en ⚙ Ajustes: el tiempo llega a través de su script.';
    if (ui.tab === 'tiempo') renderAll();
    if (manual) toast(tm.error, true);
    return;
  }
  const l = tmLugar();
  tm.cargando = true; tm.error = '';
  if (ui.tab === 'tiempo') renderAll();
  try {
    const r = await callSync('tiempo', { municipio: l.municipio, lat: l.lat, lon: l.lon }, 60000);
    if (!r.ok) {
      throw new Error(r.error === 'clave' ? 'La clave de la hoja «Asesor» no coincide con la del script'
        : r.error === 'accion desconocida' ? 'Falta poner el script nuevo de la hoja «Asesor» (Asesor 1.6.0, ver README)'
          : (r.error || 'No se pudo leer el tiempo'));
    }
    tm.datos[l.id] = { r, cargado: new Date().toISOString() };
    saveTm();
    if (manual) toast('Tiempo actualizado');
  } catch (e) {
    tm.error = (e && e.message) || String(e);
    if (manual) toast(tm.error, true);
  } finally {
    tm.cargando = false;
    if (ui.tab === 'tiempo') renderSoon();
  }
}
/* Todo lo que se pinta sale de aquí, con la hora del aparato */
function tmCalc() {
  const d = tm.datos[tm.lugar]; if (!d || !d.r) return null;
  const ahora = new Date();
  const horas = TM.horasAemet(d.r.pred);
  const ev = TM.evaluarHoras(horas, ahora, tm.horasLluvia);
  const p = Array.isArray(d.r.pred) ? d.r.pred[0] : d.r.pred;
  const ob = TM.ultimaObs(d.r.obs);
  const obReciente = !!(ob && ahora - ob.fecha < 90 * 60000);
  const obEv = ob ? TM.evaluar(ob, ev.length ? TM.lluviaDespues(horas, horas.findIndex((x) => x.k === ev[0].k), tm.horasLluvia) : null, tm.horasLluvia) : null;
  return { d, ahora, horas, ev, elaborado: p && p.elaborado, ob, obEv, obReciente, fr: TM.franjas(ahora) };
}
const tmN = (n, dec = 0) => (n == null || !isFinite(n) ? '—' : nf(n, 0, dec));
const tmMotivos = (e) => (e.motivos.length ? e.motivos.map((m) => m.txt).join(' · ') : 'todo en rango');
const tmHora = (h) => String(h).padStart(2, '0') + ':00';
const tmTitulo = (s) => String(s || '').toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (a, b, c) => b + c.toUpperCase());
function tmDia(fecha) {
  const hoyIso = hoy(), man = TM.sumarH(hoyIso, 0, 24).fecha;
  const txt = new Date(fecha + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  const t = (fecha === hoyIso ? 'hoy · ' : fecha === man ? 'mañana · ' : '') + txt;
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function tmDatos(x, dt) {
  const viento = x.viento == null ? '—' : tmN(x.viento) + (x.racha != null ? ` (ráfagas ${tmN(x.racha)})` : '') + ' km/h' + (x.dir && x.dir !== 'C' ? ' ' + x.dir : '');
  const lluvia = x.ip ? 'Ip' : tmN(x.prec, 1) + ' mm';
  return `<span><b>${tmN(x.temp)}</b> °C</span><span><b>${tmN(x.hr)}</b> %</span><span>💨 <b>${viento}</b></span><span>ΔT <b>${tmN(dt, 1)}</b></span><span>☔ ${lluvia}${x.prob != null ? ' · ' + tmN(x.prob) + ' %' : ''}</span>`;
}
function headTiempo() {
  const l = tmLugar(), c = tmCalc();
  if (!c || !c.ev.length) {
    return `<div class="tm-ahora"><span class="dot"></span><div><b>Tiempo para tratar · ${esc(l.nombre)}</b><small>${tm.cargando ? 'Pidiendo la previsión a AEMET…' : 'Sin previsión en este aparato todavía'}</small></div></div>`;
  }
  // Ahora: el dato medido si es de la última hora y media; si no, la previsión de la hora en curso
  const e = c.obReciente ? c.obEv : c.ev[0].ev;
  const de = c.obReciente ? 'medido ' + haceTxt(c.ob.fecha.toISOString()) : 'según la previsión';
  return `<div class="tm-ahora"><span class="dot ${TM_CLASE[e.nivel]}"></span><div><b>Ahora en ${esc(l.nombre)}: ${TM.NIVELES[e.nivel]}</b><small>${esc(tmMotivos(e))} · ${esc(de)}</small></div></div>`;
}
function viewTiempo() {
  const l = tmLugar(), c = tmCalc();
  let h = TM.LUGARES.length > 1 ? `<div class="seg">${TM.LUGARES.map((x) => `<button data-tmlug="${x.id}" aria-pressed="${tm.lugar === x.id}">${esc(x.nombre)}</button>`).join('')}</div>` : '';
  const frs = TM.franjas(new Date());
  h += `<div class="chips">${frs.map((f) => `<button class="chip" data-tmfr="${f.id}" aria-pressed="${tm.franja === f.id}">${esc(f.nombre)}</button>`).join('')}</div>`;
  if (tm.error) h += `<div class="alert over" style="margin-bottom:10px"><div><div class="name">No se pudo actualizar</div><div class="sub">${esc(tm.error)}</div></div></div>`;
  const pie = (c) => {
    const el = c && c.elaborado ? new Date(c.elaborado).toLocaleString('es-ES', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    return `<div class="actions" style="margin-top:14px"><button class="btn" data-act="tmact" ${tm.cargando ? 'disabled' : ''}>${tm.cargando ? 'Actualizando…' : '↻ Actualizar'}</button></div>
      <p class="small">Previsión de AEMET para el municipio de ${esc(l.munNombre)} (vale para Mula y Yéchar)${el ? ', elaborada el ' + esc(el) : ''}${c ? ' · traída ' + esc(haceTxt(c.d.cargado)) : ''}. Datos: © AEMET.</p>
      <p class="small">Sin lluvia exigida tras tratar: ${tm.horasLluvia} h (⚙ Ajustes). Respeta la etiqueta de cada producto, no trates en floración y mira el viento en la finca antes de empezar.</p>`;
  };
  if (!c) return h + `<div class="empty">${tm.cargando ? 'Pidiendo la previsión a AEMET…' : 'Todavía no hay previsión en este aparato.'}</div>` + pie(null);

  const fr = c.fr.find((f) => f.id === tm.franja) || c.fr[0];
  // Dato medido (solo en «Ahora»)
  if (fr.id === 'ahora') {
    if (c.ob) {
      const est = c.d.r.estacion || {};
      h += `<div class="tm-h tm-obs ${TM_CLASE[c.obEv.nivel]}"><div class="tm-cab"><span>Medido ${esc(haceTxt(c.ob.fecha.toISOString()))}</span><span class="tm-ver">${TM.NIVELES[c.obEv.nivel]}</span></div>
        <div class="tm-dat">${tmDatos(c.ob, c.obEv.dt)}</div>
        <div class="tm-mot">${esc(tmMotivos(c.obEv))}</div>
        <div class="tm-mot">Estación de AEMET ${esc(tmTitulo(est.ubi || c.ob.ubi))}${est.km != null ? ' · a ' + tmN(est.km, 1) + ' km' : ''}${c.obReciente ? '' : ' · <b>dato antiguo</b>'}</div></div>`;
    } else if (c.d.r.obsError) h += `<p class="small">Sin dato medido: ${esc(c.d.r.obsError)}</p>`;
  }
  const ult = c.ev.length ? c.ev[c.ev.length - 1].k : '';
  const k0 = c.ev.length ? c.ev[0].k : '';
  const hs = fr.id === 'todo' ? c.ev : TM.enFranja(c.ev, fr);
  if (!hs.length) {
    const msg = fr.hasta < k0 ? 'Esta franja ya ha pasado.' : fr.desde > ult ? 'AEMET aún no da previsión hora a hora para esta franja. Vuelve a mirarlo más tarde.' : 'Sin horas de previsión en esta franja.';
    return h + `<div class="empty">${msg}</div>` + pie(c);
  }
  const mv = TM.mejorVentana(hs);
  const corta = fr.id !== 'todo' && fr.hasta > ult;
  h += mv
    ? `<div class="tm-mejor ${TM_CLASE[mv.nivel]}"><b>${mv.nivel === 0 ? 'Mejor ventana' : 'Ninguna hora buena · la menos mala'}: ${tmHora(mv.ini.h)}${mv.n > 1 ? ' a ' + tmHora(mv.fin.h) : ''}</b><small>${mv.n === 1 ? '1 hora' : mv.n + ' horas seguidas'}${mv.ini.fecha !== hoy() ? ' · ' + esc(tmDia(mv.ini.fecha)) : ''}${mv.nivel ? ' · con precaución' : ''}</small></div>`
    : `<div class="tm-mejor mal"><b>No hay ninguna hora para tratar en esta franja</b><small>${esc(tmMotivos(hs[0].ev))}</small></div>`;
  if (corta) h += `<p class="small">La previsión hora a hora de AEMET llega hasta ${esc(tmDia(c.ev[c.ev.length - 1].fecha))} a las ${tmHora(c.ev[c.ev.length - 1].h)}.</p>`;
  let dia = '';
  h += '<div class="list">';
  for (const x of hs) {
    if (x.fecha !== dia) { dia = x.fecha; h += `<div class="day tm-day">${esc(tmDia(dia))}</div>`; }
    h += `<div class="tm-h ${TM_CLASE[x.ev.nivel]}"><div class="tm-cab"><span class="tm-hora">${tmHora(x.h)}</span><span class="tm-ver">${TM.NIVELES[x.ev.nivel]}</span></div>
      <div class="tm-dat">${tmDatos(x, x.ev.dt)}</div>${x.ev.motivos.length ? `<div class="tm-mot">${esc(tmMotivos(x.ev))}</div>` : ''}</div>`;
  }
  return h + '</div>' + pie(c);
}

/* ---------- Resumen (2.0.0) ----------
   Pestaña inicial: lo que toca (tareas, fincas, seguimientos, planes), dinero y planes, y la evolución mes a mes
   de este año frente al anterior. Los ingresos son la cuota de cada mes (cobrada o no) más los trabajos puntuales del mes. */
const mesNombre = (m) => AL.MES[m].toLowerCase();
/* Año que se mira en Resumen (2.0.2): por defecto el actual; los años con tabla de planes y cobros se pueden elegir.
   M = último mes «real» de ese año: el actual en el año en curso, diciembre en años pasados, ninguno (-1) en años futuros. */
function resumenY() {
  const H = HOYM(), Y = ui.resY && aniosDisponibles().includes(ui.resY) ? ui.resY : H.y;
  return { Y, M: Y === H.y ? H.m : Y < H.y ? 11 : -1, actual: Y === H.y };
}
function planesAnio(y) {
  let enviados = 0, base = 0, planes = 0;
  for (let m = 0; m < 12; m++) { const p = AL.statsPlanes(state, y, m); enviados += p.enviados; base += p.base; planes = Math.max(planes, p.planes); }
  return { enviados, base, planes, pct: base ? enviados / base : null };
}
function datosResumen() {
  const H = HOYM(), P = MESP(), h = hoy(), { Y, M, actual } = resumenY();
  const plMes = actual || Y === P.y; // planes: el mes de los planes (desde el 20, el siguiente), también si es ya del año que viene
  const ev = AL.evolucion(state, Y), ant = AL.evolucion(state, Y - 1);
  const D = AL.deudas(state, h);
  const deuda = D.reduce((a, d) => a + d.total, 0);
  const anio = ev.meses.reduce((a, x) => a + x.total, 0);
  const cobrado = ev.meses.reduce((a, x) => a + x.cobrado, 0);
  const hastaHoy = ev.meses.filter((x) => x.m <= M).reduce((a, x) => a + x.total, 0);
  return { H, P, plMes, h, Y, M, actual, ev, ant, D, deuda, anio, cobrado, hastaHoy, pl: plMes ? statsPl(P.y, P.m) : M < 0 ? { enviados: 0, base: 0, planes: 0, pct: null, futuro: true } : planesAnio(Y), plTxt: plMes ? AL.MC[P.m] : String(Y), plAviso: !(plMes && P.sig) };
}
function headResumen() {
  const r = datosResumen();
  return `<div class="kpis">${kpi('Asesoría ' + r.Y, eur0(r.anio))}${kpi('Cobrado ' + r.Y, eur0(r.cobrado))}${kpi('Pendiente de cobro', eur0(r.deuda), r.deuda ? 'warn' : '')}${kpi('Planes ' + r.plTxt, r.pl.pct == null ? '—' : Math.round(r.pl.pct * 100) + ' %', r.pl.pct != null && r.pl.pct < 1 && r.plAviso ? 'warn' : '')}</div>`;
}
const tile = (ir, titulo, valor, sub = '', cls = '', extra = '') => `<button class="rtile ${cls}" data-ir="${esc(ir)}"><span class="rt-t">${esc(titulo)}</span><strong>${valor}</strong>${sub ? `<span class="rt-s">${sub}</span>` : ''}${extra}</button>`;
const barra = (p) => `<span class="rt-bar"><i style="width:${Math.max(0, Math.min(100, Math.round(p * 100)))}%"></i></span>`;
function viewResumen() {
  const ini = inicioVacio(); if (ini) return ini;
  const r = datosResumen(), h = r.h;
  const fe = fincasEst(), toca = fe.filter((x) => x.e.toca).length;
  const segs = AL.seguimientos(state), segV = segs.filter((v) => v.seg && v.seg < h).length;
  const T = state.tareas, tSem = T.filter((t) => t.limite && AL.grupoSemana(t, h) === 0).length, tVen = T.filter((t) => AL.vencida(t, h)).length;
  const sinEnviar = AL.filasPlanes(state, r.P.y, r.P.m).filter((x) => (x.r.env[r.P.m] || 'N') === 'N').length;
  const fecha = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  let html = `<div class="res-top"><div class="res-fecha">${esc(fecha.charAt(0).toUpperCase() + fecha.slice(1))}</div><label class="res-anio"><span>Año</span><select id="resY">${aniosDisponibles().slice().reverse().map((y) => opt(y, y, y === r.Y)).join('')}</select></label><button class="btn primary res-inf" data-act="informes">📄 Informes</button></div>`;
  // Año nuevo sin tabla de planes y cobros: se avisa (no se crea sola)
  if (r.actual) { const falta = [r.Y, r.P.y].find((y) => !state.años[y]); if (falta) html += avisoAnio(falta); }
  // Lo que toca
  html += `<h3 class="rsec">Lo que toca</h3><div class="rtiles">
    ${tile('org', 'Tareas esta semana', tSem, tVen ? `<b class="neg">${plural(tVen, 'vencida', 'vencidas')}</b>` : 'ninguna vencida', tVen ? 'warn' : '')}
    ${tile('visitas:toca', 'Fincas que toca visitar', toca + '<small> / ' + fe.length + '</small>', fe.length ? Math.round((fe.length - toca) / fe.length * 100) + ' % al día' : '', toca ? 'warn' : '')}
    ${tile('visitas:seg', 'Seguimientos', segs.length, segV ? `<b class="neg">${plural(segV, 'vencido', 'vencidos')}</b>` : 'ninguno vencido', segV ? 'warn' : '')}
    ${tile('clientes:planes', 'Planes sin enviar · ' + AL.MC[r.P.m], state.años[r.P.y] ? sinEnviar : '—', (!state.años[r.P.y] ? 'falta crear la tabla de ' + r.P.y : sinEnviar ? plural(sinEnviar, 'cliente', 'clientes') + ' en «No enviado»' : 'todo enviado o no aplica') + (r.P.sig ? ' · mes que viene' : ''), sinEnviar && !r.P.sig ? 'warn' : '')}
  </div>`;
  const prox = AL.ordenarTareas(T.filter((t) => t.limite && AL.grupoSemana(t, h) <= 0), h);
  html += prox.length ? `<div class="list rlist">${prox.slice(0, 6).map((t) => filaTarea(t, h)).join('')}</div>${prox.length > 6 ? `<button class="rmas" data-ir="org">Ver las ${prox.length} en Organización ›</button>` : ''}` : '<p class="small" style="margin:8px 4px 0">Sin tareas para esta semana.</p>';
  // Dinero y planes (del año elegido; el pendiente de cobro es siempre el de hoy, de todos los años)
  const tP = r.D.reduce((a, d) => a + d.tPunt, 0);
  const cobSub = r.actual ? 'de ' + eur0(r.hastaHoy) + ' hasta ' + mesNombre(r.M) : r.M < 0 ? 'de ' + eur0(r.anio) + ' previsto' : 'de ' + eur0(r.hastaHoy) + ' del año';
  let cuarta;
  if (r.actual) { const x = r.ev.meses[r.M]; cuarta = tile('clientes:cobros', 'Asesoría de ' + mesNombre(r.M), eur0(x.total), plural(x.clientes, 'cliente', 'clientes') + ' con cuota' + (x.punt ? ' · puntuales ' + eur0(x.punt) : '')); }
  else { const nCli = Math.max(0, ...r.ev.meses.map((x) => x.clientes)); cuarta = tile('clientes:cobros', 'Media mensual ' + r.Y, eur0(r.anio / 12), 'hasta ' + plural(nCli, 'cliente', 'clientes') + ' con cuota'); }
  html += `<h3 class="rsec">Dinero y planes${r.actual ? '' : ' · ' + r.Y}</h3><div class="rtiles">
    ${tile('inf:deudas', 'Pendiente de cobro (hoy)', eur0(r.deuda), r.D.length ? plural(r.D.length, 'cliente', 'clientes') + (tP ? ' · ' + eur0(tP) + ' de puntuales' : '') : 'todo cobrado 🎉', r.deuda ? 'warn' : '')}
    ${tile('clientes:cobros', 'Cobrado ' + r.Y, eur0(r.cobrado), cobSub, '', barra(r.hastaHoy ? r.cobrado / r.hastaHoy : 0))}
    ${tile('clientes:planes', 'Planes enviados · ' + r.plTxt, r.pl.pct == null ? '—' : Math.round(r.pl.pct * 100) + ' %', r.pl.futuro ? 'el año aún no ha empezado' : r.pl.base ? r.pl.enviados + ' de ' + r.pl.base + ' planes' + (!r.plMes ? ' en el año' : r.P.sig ? ' · mes que viene' : '') : (r.plMes ? 'sin planes en ' + mesNombre(r.P.m) : 'sin planes'), r.pl.pct != null && r.pl.pct < 1 && r.plAviso ? 'warn' : '', barra(r.pl.pct || 0))}
    ${cuarta}
  </div>`;
  // Evolución
  html += `<h3 class="rsec">Evolución ${r.Y} frente a ${r.Y - 1}</h3>`;
  if (!r.ant.hay) html += `<p class="small" style="margin:-2px 4px 8px">No hay datos de ${r.Y - 1} en Asesor: solo se ve ${r.Y}.</p>`;
  const G = [['ingresos', 'Ingresos de asesoría', '€ al mes · cuota del mes y puntuales'], ['planes', 'Planes de abonado', 'contratados cada mes'], ['clientes', 'Clientes de asesoramiento', 'con planes y cobros ese mes'], ['fincas', 'Fincas', 'que asesoras (foto de cada mes desde dic. 2026)']];
  html += `<div class="gcards">${G.map(([k, t, s]) => `<div class="gcard" data-gk="${k}"><div class="gcab"><div><b>${esc(t)}</b><span>${esc(s)}</span></div><strong id="gv-${k}"></strong></div><div class="chart" data-g="${k}"></div><div class="gley" id="gl-${k}"></div><div class="gdet" id="gd-${k}">Toca un mes para ver el detalle</div></div>`).join('')}</div>`;
  return html;
}

/* Gráficos SVG propios (sin librerías): se dibujan al ancho real de su caja y se rehacen al girar la tablet */
function serieGraf(k) {
  const H = HOYM(), { Y, M, actual } = resumenY(), cur = AL.evolucion(state, Y), ant = AL.evolucion(state, Y - 1);
  if (k === 'ingresos') return { tipo: 'barras', cur: cur.meses, prev: ant.hay ? ant.meses.map((x) => x.total) : null, hasta: M, hoy: actual ? H.m : -1, fmt: eur0 };
  if (k === 'fincas') {
    const F = AL.fotos(state), v = (y) => AL.MC.map((_, m) => { const f = F.find((x) => x.mes === AL.ym(y, m)); return f ? f.fincas : null; });
    const c = v(Y); if (actual && c[H.m] == null) c[H.m] = fincasEst().length;
    const p = v(Y - 1);
    return { tipo: 'linea', cur: c, prev: p.some((x) => x != null) ? p : null, hasta: M, hoy: actual ? H.m : -1, fmt: (n) => nf(n, 0, 0) };
  }
  return { tipo: 'linea', cur: cur.meses.map((x) => (cur.hay ? x[k] : null)), prev: ant.hay ? ant.meses.map((x) => x[k]) : null, hasta: M, hoy: actual ? H.m : -1, fmt: (n) => nf(n, 0, 0) };
}
/* Escala del eje: el paso más pequeño (1, 2, 2,5 o 5 × 10^n; en recuentos, sin decimales) con el que caben los datos en 5 rayas o menos */
function escala(v, entero) {
  const top = Math.max(entero ? 1 : 10, v * 1.05);
  for (let e = 0; e < 12; e++) {
    for (const b of [1, 2, 2.5, 5]) {
      const step = b * Math.pow(10, e);
      if (entero && step % 1) continue;
      if (step * 5 >= top) return { step, max: step * Math.ceil(top / step) };
    }
  }
  return { step: top / 4, max: top };
}
const kFmt = (n) => (n >= 10000 ? nf(n / 1000, 0, 0) + ' k' : n >= 1000 ? nf(n / 1000, 0, 1) + ' k' : nf(n, 0, 0));
function svgGraf(sr, w) {
  const h = Math.round(Math.max(150, Math.min(230, w * 0.42)));
  const L = 38, R = 8, T = 10, B = 22, iw = w - L - R, ih = h - T - B, cw = iw / 12;
  const curV = sr.tipo === 'barras' ? sr.cur.map((x) => x.total) : sr.cur;
  const esc0 = escala(Math.max(0, ...curV.filter((x) => x != null), ...(sr.prev || []).filter((x) => x != null)), sr.tipo !== 'barras'), max = esc0.max;
  const Y = (v) => T + ih - (v / max) * ih, X = (m) => L + cw * m + cw / 2;
  let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Gráfico mes a mes">`;
  for (let i = 0; i <= Math.round(max / esc0.step); i++) {
    const v = esc0.step * i, y = Y(v);
    s += `<line x1="${L}" x2="${w - R}" y1="${y}" y2="${y}" class="g-grid"/><text x="${L - 6}" y="${y + 3.5}" class="g-ax" text-anchor="end">${esc(kFmt(v))}</text>`;
  }
  AL.MC.forEach((n, m) => { s += `<text x="${X(m)}" y="${h - 6}" class="g-ax${m === sr.hoy ? ' g-hoy' : ''}" text-anchor="middle">${n.charAt(0)}</text>`; });
  if (sr.tipo === 'barras') {
    const bw = Math.min(26, cw * 0.62);
    sr.cur.forEach((x, m) => {
      const x0 = X(m) - bw / 2;
      if (!x.total) return;
      if (m > sr.hasta) { s += `<rect x="${x0}" y="${Y(x.total)}" width="${bw}" height="${T + ih - Y(x.total)}" rx="3" class="g-prev"/>`; return; }
      const yc = Y(x.cobrado);
      if (x.cobrado) s += `<rect x="${x0}" y="${yc}" width="${bw}" height="${T + ih - yc}" rx="3" class="g-cob"/>`;
      if (x.total > x.cobrado) s += `<rect x="${x0}" y="${Y(x.total)}" width="${bw}" height="${yc - Y(x.total)}" rx="3" class="g-pend"/>`;
    });
  }
  const linea = (vals, cls, r) => {
    let d = '', puntos = '';
    vals.forEach((v, m) => { if (v == null) return; d += (d ? ' L' : 'M') + X(m).toFixed(1) + ' ' + Y(v).toFixed(1); puntos += `<circle cx="${X(m).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="${r}" class="${cls}-p"/>`; });
    return d ? `<path d="${d}" class="${cls}"/>` + puntos : '';
  };
  if (sr.prev) s += linea(sr.prev, 'g-lant', 2.4);
  if (sr.tipo === 'linea') s += linea(sr.cur.map((v, m) => (m <= sr.hasta ? v : null)), 'g-lcur', 3);
  for (let m = 0; m < 12; m++) s += `<rect x="${L + cw * m}" y="${T}" width="${cw}" height="${ih + B}" class="g-hit" data-gm="${m}"/>`;
  return s + '</svg>';
}
function detalleGraf(k, m) {
  const sr = serieGraf(k), H = { y: resumenY().Y };
  const p = sr.prev ? sr.prev[m] : null;
  const ant = p == null ? '' : ` · ${H.y - 1}: ${sr.fmt(p)}`;
  if (k === 'ingresos') {
    const x = sr.cur[m];
    if (m > sr.hasta) return `<b>${AL.MES[m]} ${H.y}</b>: previsto ${eur0(x.total)}${ant}`;
    return `<b>${AL.MES[m]} ${H.y}</b>: ${eur0(x.total)} (cobrado ${eur0(x.cobrado)}${x.total > x.cobrado ? ', sin cobrar ' + eur0(x.total - x.cobrado) : ''}${x.punt ? ', puntuales ' + eur0(x.punt) : ''})${ant}`;
  }
  const v = m <= sr.hasta ? sr.cur[m] : null;
  return `<b>${AL.MES[m]} ${H.y}</b>: ${v == null ? '—' : sr.fmt(v)}${ant}`;
}
function pintarGraficos() {
  const H = { y: resumenY().Y };
  $$('.chart[data-g]').forEach((el) => {
    const k = el.dataset.g, sr = serieGraf(k);
    const w = Math.max(240, Math.floor(el.clientWidth || 320));
    el.innerHTML = svgGraf(sr, w);
    const val = $('#gv-' + k), ley = $('#gl-' + k), det = $('#gd-' + k);
    if (k === 'ingresos') {
      if (val) val.textContent = eur0(sr.cur.reduce((a, x) => a + x.total, 0));
      if (ley) ley.innerHTML = `<span><i class="l-cob"></i>Cobrado</span><span><i class="l-pend"></i>Sin cobrar</span>${sr.hasta < 11 ? '<span><i class="l-prev"></i>Previsto</span>' : ''}${sr.prev ? `<span><i class="l-ant"></i>${H.y - 1}</span>` : ''}`;
    } else {
      const v = sr.hasta >= 0 ? sr.cur[sr.hasta] : null;
      if (val) val.textContent = v == null ? '—' : sr.fmt(v);
      if (ley) ley.innerHTML = `<span><i class="l-cur"></i>${H.y}</span>${sr.prev ? `<span><i class="l-ant"></i>${H.y - 1}</span>` : ''}`;
    }
    $$('[data-gm]', el).forEach((r) => { r.onclick = () => { $$('.g-hit.sel', el).forEach((x) => x.classList.remove('sel')); r.classList.add('sel'); if (det) det.innerHTML = detalleGraf(k, Number(r.dataset.gm)); }; });
  });
}
let grafTimer = null;
window.addEventListener('resize', () => { clearTimeout(grafTimer); grafTimer = setTimeout(() => { if (ui.tab === 'resumen' && !escribiendo()) pintarGraficos(); }, 150); });
/* Ir desde una tarjeta del Resumen a su sitio */
function irA(dest) {
  const [tab, sub] = String(dest).split(':');
  if (tab === 'inf') return abrirInforme(sub);
  if (tab === 'visitas') { ui.vSeg = sub || 'toca'; ui.qV = ''; }
  if (tab === 'clientes') { const R = resumenY(); ui.cSeg = sub || 'fichas'; ui.year = R.Y; ui.month = R.actual ? HOYM().m : R.M < 0 ? 0 : 11; ui.mesTocado = !(R.actual || (sub === 'planes' && R.Y === MESP().y)); if (sub === 'cobros') ui.cobFiltro = 'pend'; }
  if (tab === 'org') { ui.oSem = 'todas'; ui.oCli = 'todos'; ui.oTipo = 'Todos'; ui.oPrio = 'Todas'; }
  ui.tab = tab; renderAll(); window.scrollTo(0, 0);
}
/* Foto del mes (clientes, fincas y planes) para ver la evolución de las fincas: se guarda en los ajustes y viaja a los otros aparatos */
function tomarFoto() {
  if (!IX || AL.virgen(state)) return;
  const k = AL.claveFoto(hoy()), v = AL.fotoMes(state, IX, hoy());
  if (JSON.stringify(state.ajustes[k] || null) !== JSON.stringify(v)) commit((s) => { s.ajustes[k] = v; }, { render: false });
}

/* ---------- Filtro por cultivo y planificar visitas (2.0.0) ---------- */
function chipsCultivo(fe, sel, attr) {
  const cs = AL.cultivosDe(fe);
  if (!cs.length) return '';
  return `<div class="chips cult">${[['', 'Todos los cultivos', fe.length], ...cs.map((c) => [c.nombre, c.nombre, c.n])].map(([v, t, n]) => `<button class="chip sm" ${attr}="${esc(v)}" aria-pressed="${N(sel) === N(v)}">${esc(t)} <span class="cn">${n}</span></button>`).join('')}</div>`;
}
function vistaCultivo(cultivo, q) {
  const fe = fincasEst().filter((x) => AL.tieneCultivo(x.f, cultivo) && (!q || coincide(fincaTexto(x), q)));
  if (!fe.length) return '<div class="empty">Ninguna finca de ' + esc(cultivo.toLowerCase()) + ' coincide.</div>';
  const grupos = new Map();
  for (const x of fe) { if (!grupos.has(x.c.id)) grupos.set(x.c.id, { c: x.c, L: [] }); grupos.get(x.c.id).L.push(x); }
  const peso = (x) => (x.e.dias == null ? 1e9 : x.e.dias);
  const G = [...grupos.values()].sort((a, b) => Math.max(...b.L.map(peso)) - Math.max(...a.L.map(peso)) || a.c.nombre.localeCompare(b.c.nombre, 'es'));
  const toca = fe.filter((x) => x.e.toca).length;
  let html = `<div class="cult-res"><div><b>${plural(fe.length, 'finca', 'fincas')}</b> de ${esc(cultivo.toLowerCase())} en ${plural(G.length, 'cliente', 'clientes')}${toca ? ` · <span class="neg">${toca} ${toca === 1 ? 'toca' : 'tocan'} visitar</span>` : ''}</div><button class="btn primary sm" data-planc="${esc(cultivo)}">📅 Planificar visitas</button></div><div class="list ccards">`;
  for (const g of G) {
    html += `<div class="ccard"><button class="ccab" data-ficha="${esc(g.c.id)}"><b>${esc(g.c.nombre)}</b><span>${plural(g.L.length, 'finca', 'fincas')} ›</span></button>`;
    for (const x of g.L.sort((a, b) => peso(b) - peso(a))) {
      const u = AL.ultimaDeCultivo(state, x.f.id, cultivo);
      const t = state.tareas.find((y) => y.tipo === 'Visita' && y.fin === x.f.id);
      html += `<button class="cfin" data-visfin="${esc(x.f.id)}" data-cli="${esc(x.c.id)}"><div class="main"><div class="name">${esc(x.f.nombre)}</div><div class="sub">${u && u.plagas ? '🐛 ' + esc(u.plagas) : u ? 'Sin plagas anotadas en ' + esc(cultivo.toLowerCase()) : 'Sin visitas de ' + esc(cultivo.toLowerCase())}</div></div>
        <div class="side"><div class="${x.e.toca ? 'neg' : ''}" style="font-weight:600">${esc(x.e.texto)}</div>${t ? `<div class="small">📅 ${esc(semanaTxt(t))}</div>` : ''}</div></button>`;
    }
    html += '</div>';
  }
  return html + '</div>';
}
/* Hoja para pasar a Organización las visitas a las fincas de un cultivo: todas marcadas menos las visitadas en los
   últimos 7 días; las que ya tienen visita planificada no se repiten. */
function abrirPlanificar(cultivo) {
  const props = AL.propuestaPlanificar(state, fincasEst().filter((x) => AL.tieneCultivo(x.f, cultivo)), hoy(), 7)
    .sort((a, b) => (b.e.dias == null ? 1e9 : b.e.dias) - (a.e.dias == null ? 1e9 : a.e.dias) || a.c.nombre.localeCompare(b.c.nombre, 'es'));
  const sel = new Set(props.filter((x) => x.marcada).map((x) => x.f.id));
  const f = { n: 0, prio: 'Alta', motivo: '' };
  const draw = () => {
    const body = $('.sheet-body', sheetRoot); if (!body) return;
    const libres = props.filter((x) => !x.plan);
    body.innerHTML = `<p class="small" style="margin-top:0">Fincas de ${esc(cultivo.toLowerCase())} de tus clientes de asesoramiento. Salen marcadas todas menos las visitadas en los últimos 7 días; las que ya tienen visita planificada no se repiten.</p>
      <div class="fld"><span>Semana</span><div class="chips wrap" id="plS">${SEMANAS.map(([t, n]) => `<button type="button" class="chip" data-n="${n}" aria-pressed="${f.n === n}">${t}</button>`).join('')}</div></div>
      <div class="fld"><span>Prioridad</span><div class="chips" id="plP">${AL.PRIORIDADES.map((p) => `<button type="button" class="chip prio-${p.toLowerCase()}" data-v="${p}" aria-pressed="${f.prio === p}">${p}</button>`).join('')}</div></div>
      <label class="fld"><span>Motivo (opcional)</span><input type="text" id="plM" autocomplete="off" value="${esc(f.motivo)}" placeholder="Ej. alerta de mosca blanca"></label>
      <div class="pl-cab"><b>${sel.size} de ${libres.length} marcadas</b><span><button class="chip xs" id="plT">Todas</button> <button class="chip xs" id="plN">Ninguna</button></span></div>
      <div class="list compact">${props.map((x) => x.plan
        ? `<div class="chk off"><span class="box-i">📅</span><div class="main"><div class="name">${esc(x.f.nombre)}</div><div class="sub">${esc(x.c.nombre)} · ya planificada ${esc(semanaTxt(x.plan))}</div></div></div>`
        : `<label class="chk"><input type="checkbox" data-pf="${esc(x.f.id)}" ${sel.has(x.f.id) ? 'checked' : ''}><span class="box-i"></span><div class="main"><div class="name">${esc(x.f.nombre)}</div><div class="sub">${esc(x.c.nombre)} · ${x.e.ultima ? 'visitada ' + esc(x.e.texto) : 'sin visitas'}${x.reciente ? ' · reciente' : ''}</div></div></label>`).join('')}</div>
      <div class="actions sticky-act"><button class="btn primary" id="plG" ${sel.size ? '' : 'disabled'}>Planificar ${plural(sel.size, 'visita', 'visitas')}</button></div>`;
    $('#plS', body).onclick = (e) => { const b = e.target.closest('[data-n]'); if (b) { f.n = Number(b.dataset.n); redrawSheet(); } };
    $('#plP', body).onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) { f.prio = b.dataset.v; redrawSheet(); } };
    $('#plM', body).oninput = (e) => { f.motivo = e.target.value; };
    $('#plT', body).onclick = () => { libres.forEach((x) => sel.add(x.f.id)); redrawSheet(); };
    $('#plN', body).onclick = () => { sel.clear(); redrawSheet(); };
    $$('[data-pf]', body).forEach((i) => { i.onchange = () => { if (i.checked) sel.add(i.dataset.pf); else sel.delete(i.dataset.pf); redrawSheet(); }; });
    $('#plG', body).onclick = () => {
      const lim = AL.domingoEn(hoy(), f.n), mot = f.motivo.trim();
      let n = 0;
      const ok = commit((s) => {
        for (const x of props) {
          if (!sel.has(x.f.id) || s.tareas.some((t) => t.tipo === 'Visita' && t.fin === x.f.id)) continue;
          s.tareas.push({ id: uid('ta'), tipo: 'Visita', cli: x.c.id, fin: x.f.id, finNom: x.f.nombre, texto: mot ? 'Visitar ' + x.f.nombre + ' · ' + mot : '', limite: lim, prioridad: f.prio, creada: hoy(), ts: Date.now() });
          n++;
        }
      });
      if (ok) { closeSheet(); toast(plural(n, 'visita planificada', 'visitas planificadas') + ' hasta el domingo ' + fechaCorta(lim)); }
    };
  };
  openSheet('Planificar visitas · ' + cultivo, '', draw);
  draw();
}

/* ---------- Informes en PDF y Excel (2.0.0) ---------- */
function abrirInformes() {
  const body = openSheet('Informes', `<p class="small" style="margin-top:0">Se crean en este aparato, también sin conexión. El PDF lleva la cabecera de ${esc(state.ajustes.marca || 'FG Agro')}; cada informe sale también en Excel.</p>
    <div class="list compact">${INF.TIPOS.map((t) => `<button class="row" data-inf="${t.id}"><div class="main"><div class="name">${t.icono} ${esc(t.titulo)}</div><div class="sub">${esc(t.desc)}</div></div><div class="side">›</div></button>`).join('')}</div>
    <p class="small">Datos del pie (nombre, teléfono, correo) y la nota del extracto: ⚙ Ajustes › Informes.</p>`);
  $$('[data-inf]', body).forEach((b) => { b.onclick = () => reopen(() => abrirInforme(b.dataset.inf)); });
}
const PERIODOS = [['mes', 'Este mes'], ['mesAnt', 'Mes pasado'], ['3m', 'Últimos 3 meses'], ['anio', 'Este año'], ['anioAnt', 'Año pasado'], ['fechas', 'Otras fechas']];
function rangoPeriodo(k, f) {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const iso = (dt) => dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  if (k === 'mes') return { desde: iso(new Date(y, m, 1)), hasta: iso(new Date(y, m + 1, 0)) };
  if (k === 'mesAnt') return { desde: iso(new Date(y, m - 1, 1)), hasta: iso(new Date(y, m, 0)) };
  if (k === '3m') return { desde: iso(new Date(y, m - 2, 1)), hasta: iso(new Date(y, m + 1, 0)) };
  if (k === 'anio') return { desde: y + '-01-01', hasta: y + '-12-31' };
  if (k === 'anioAnt') return { desde: (y - 1) + '-01-01', hasta: (y - 1) + '-12-31' };
  return { desde: f.desde || '', hasta: f.hasta || '' };
}
function cultivosTodos() {
  return AL.uniq([...AL.cultivosDe(fincasEst()).map((c) => c.nombre), ...state.cultivos.filter((c) => N(c) !== 'otro')]).sort((a, b) => a.localeCompare(b, 'es'));
}
let finf = null;
function ctxInforme() { return { st: state, ix: IX, hoy: hoy(), ajustes: state.ajustes }; }
function opcionesInforme() {
  const f = finf, o = { cli: f.cli || '', cultivo: f.cultivo || '', y: f.y };
  if (f.tipo === 'visitas' || f.tipo === 'trat') Object.assign(o, rangoPeriodo(f.per, f));
  return o;
}
function abrirInforme(tipo, pre = {}) {
  const T = INF.TIPOS.find((t) => t.id === tipo); if (!T) return;
  finf = { tipo, per: 'mes', desde: '', hasta: '', cli: pre.cli || '', cultivo: pre.cultivo || '', y: pre.y || HOYM().y, res: null };
  if (tipo === 'anual' && !pre.y) finf.y = HOYM().y;
  openSheet(T.icono + ' ' + T.titulo, '', dibujarInforme);
  dibujarInforme();
}
function dibujarInforme() {
  const body = $('.sheet-body', sheetRoot); if (!body || !finf) return;
  const f = finf, h = hoy();
  const clis = [...AL.delAsesor(state), ...AL.soloPuntuales(state)];
  let html = '';
  if (f.tipo === 'visitas' || f.tipo === 'trat') {
    html += `<div class="fld"><span>Periodo</span><div class="chips wrap" id="ifP">${PERIODOS.map(([k, t]) => `<button type="button" class="chip sm" data-v="${k}" aria-pressed="${f.per === k}">${t}</button>`).join('')}</div></div>`;
    if (f.per === 'fechas') html += `<div class="grid2"><label class="fld"><span>Desde</span><input type="date" id="ifD" value="${esc(f.desde)}"></label><label class="fld"><span>Hasta</span><input type="date" id="ifH" value="${esc(f.hasta)}"></label></div>`;
    else { const r = rangoPeriodo(f.per, f); html += `<p class="hint">${esc(INF.periodoTxt(r))}</p>`; }
    html += `<label class="fld"><span>Cliente</span><select id="ifC"><option value="">Todos los clientes</option>${clis.map((c) => opt(c.id, c.nombre, c.id === f.cli)).join('')}</select></label>`;
  }
  if (f.tipo === 'visitas' || f.tipo === 'trat' || f.tipo === 'clientes') {
    html += `<label class="fld"><span>Cultivo</span><select id="ifU"><option value="">Todos los cultivos</option>${cultivosTodos().map((c) => opt(c, c, N(c) === N(f.cultivo))).join('')}</select></label>`;
  }
  if (f.tipo === 'extracto') {
    const D = AL.deudas(state, h);
    if (f.cli && !D.some((d) => d.cli === f.cli) && !AL.cliente(state, f.cli)) f.cli = '';
    html += D.length || f.cli ? `<label class="fld"><span>Cliente</span><select id="ifC"><option value="">Elige un cliente…</option>${D.map((d) => opt(d.cli, nomCli(d.cli) + ' · ' + eur(d.total), d.cli === f.cli)).join('')}${f.cli && !D.some((d) => d.cli === f.cli) ? opt(f.cli, nomCli(f.cli) + ' · nada pendiente', true) : ''}</select></label>` : '<div class="empty">Nadie te debe nada ahora mismo 🎉</div>';
  }
  if (f.tipo === 'anual') {
    const ys = AL.uniq([...aniosDisponibles(), ...state.visitas.map((v) => (v.fecha || '').slice(0, 4)), ...state.trat.map((t) => (t.fecha || '').slice(0, 4))].map(String).filter((y) => /^\d{4}$/.test(y))).map(Number).sort((a, b) => b - a);
    html += `<div class="grid2"><label class="fld"><span>Cliente</span><select id="ifC"><option value="">Elige un cliente…</option>${clis.map((c) => opt(c.id, c.nombre, c.id === f.cli)).join('')}</select></label>
      <label class="fld"><span>Año</span><select id="ifY">${ys.map((y) => opt(y, y, y === Number(f.y))).join('')}</select></label></div>`;
  }
  if (f.tipo === 'deudas') html += `<p class="small" style="margin-top:0">Cuotas vencidas sin cobrar de todos los años (el mes en curso cuenta, se cobra por adelantado) y trabajos puntuales sin cobrar, a ${fF(h)}.</p>`;
  // Vista previa de las cifras
  const falta = (f.tipo === 'extracto' || f.tipo === 'anual') && !f.cli;
  let model = null, err = '';
  if (!falta) { try { model = INF.construir(f.tipo, opcionesInforme(), ctxInforme()); } catch (e) { err = e.message || String(e); } }
  if (model) html += `<div class="inf-prev">${model.resumen.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>${model.vacio ? `<p class="hint warn">${esc(model.vacioTxt || 'No hay nada que poner en el informe con estos filtros.')}</p>` : ''}`;
  else if (err) html += `<p class="hint warn">${esc(err)}</p>`;
  const listo = model && !model.vacio;
  html += `<div class="actions two"><button class="btn primary" id="ifPdf" ${listo ? '' : 'disabled'}>Crear PDF</button><button class="btn" id="ifXls" ${listo ? '' : 'disabled'}>Excel</button></div>`;
  if (f.res) {
    const tactil = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    html += `<div class="inf-ok"><div><b>${f.res.ext === 'pdf' ? '📄' : '📊'} ${esc(f.res.nombre)}</b><span>${f.res.ext === 'pdf' ? plural(f.res.paginas, 'página', 'páginas') + ' · ' : ''}${nf(f.res.blob.size / 1024, 0, 0)} KB</span></div>
      <div class="actions two"><button class="btn primary" id="ifSh">Compartir</button><button class="btn" id="ifDl">${tactil ? 'Guardar' : 'Descargar'}</button></div>
      ${f.res.ext === 'pdf' && !tactil ? '<div class="actions"><button class="btn" id="ifVer">Abrir en otra pestaña</button></div>' : ''}</div>`;
  }
  body.innerHTML = html;
  const ch = () => { f.res = null; redrawSheet(); };
  const P = $('#ifP', body); if (P) P.onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; if (b.dataset.v === 'fechas' && f.per !== 'fechas') { const r = rangoPeriodo(f.per, f); f.desde = r.desde; f.hasta = r.hasta; } f.per = b.dataset.v; ch(); };
  const D = $('#ifD', body); if (D) D.onchange = () => { f.desde = D.value; ch(); };
  const Hh = $('#ifH', body); if (Hh) Hh.onchange = () => { f.hasta = Hh.value; ch(); };
  const C = $('#ifC', body); if (C) C.onchange = () => { f.cli = C.value; ch(); };
  const U = $('#ifU', body); if (U) U.onchange = () => { f.cultivo = U.value; ch(); };
  const Y = $('#ifY', body); if (Y) Y.onchange = () => { f.y = Number(Y.value); ch(); };
  $('#ifPdf', body).onclick = () => crearInforme('pdf');
  $('#ifXls', body).onclick = () => crearInforme('xlsx');
  if (f.res) {
    $('#ifSh', body).onclick = () => compartirArchivo(f.res.blob, f.res.nombre, f.res.titulo);
    $('#ifDl', body).onclick = () => { descargar(f.res.nombre, f.res.blob); toast('Guardado en Descargas'); };
    const V = $('#ifVer', body); if (V) V.onclick = () => { const u = URL.createObjectURL(f.res.blob); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60000); };
  }
}
async function crearInforme(ext) {
  const f = finf; if (!f) return;
  const btn = $(ext === 'pdf' ? '#ifPdf' : '#ifXls', sheetRoot);
  if (btn) { btn.disabled = true; btn.textContent = 'Creando…'; }
  try {
    const model = INF.construir(f.tipo, opcionesInforme(), ctxInforme());
    const nombre = (INF.slug(model.nombre) || 'Informe') + '.' + ext;
    if (ext === 'pdf') {
      await cargarScript('vendor/jspdf.umd.min.js');
      await cargarScript('vendor/jspdf.plugin.autotable.min.js');
      const aj = state.ajustes || {};
      const r = INF.pdf(model, { marca: aj.marca || 'FG Agro', titular: aj.infTitular || '', telefono: aj.infTelefono || '', email: aj.infEmail || '', hoy: hoy() });
      f.res = { ext, blob: r.blob, paginas: r.paginas, nombre, titulo: model.titulo };
    } else {
      await cargarScript('vendor/xlsx.mini.min.js');
      f.res = { ext, blob: INF.excel(model), nombre, titulo: model.titulo };
    }
  } catch (e) { console.error(e); toast('No se pudo crear el informe: ' + (e.message || e), true); f.res = null; }
  if (finf === f) redrawSheet();
}
/* En móvil y tablet se comparte (WhatsApp, correo, Drive); si el navegador no deja, se descarga */
async function compartirArchivo(blob, nombre, titulo) {
  try {
    const file = new File([blob], nombre, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: titulo || nombre }); return; }
    descargar(nombre, blob); toast('Este navegador no deja compartir: se ha descargado');
  } catch (e) { if (!(e && e.name === 'AbortError')) { descargar(nombre, blob); toast('No se pudo compartir: se ha descargado', true); } }
}

/* ---------- Arranque ---------- */
async function init() {
  try {
    const [s, m, y, pl, ti] = await Promise.all([dbGet('state'), dbGet('mx'), dbGet('sync'), dbGet('planesAbonado'), dbGet('tiempo'), CUI.cargar()]);
    if (pl) pa = { ...pa, ...pl };
    if (ti) tm = { ...tm, ...ti, cargando: false, error: '' };
    // 1.6.1: un solo lugar (Mula · Yéchar). Lo guardado de «Yéchar» o de otras coordenadas se vuelve a pedir.
    if (!TM.LUGARES.some((l) => l.id === tm.lugar)) tm.lugar = TM.LUGARES[0].id;
    for (const k of Object.keys(tm.datos || {})) if (!TM.LUGARES.some((l) => l.id === k)) delete tm.datos[k];
    state = AL.migrar(s);
    if (m) mx = { ...mx, ...m };
    if (y) sync = { ...sync, ...y };
    IX = mx.data ? MX.indexar(mx.data) : null;
    // 1.2.0: sellos por registro (0 si el aparato está vacío, para no pisar nada de la hoja; 1 si ya tenía datos)
    const sellos = AL.prepararSellos(state, AL.virgen(state) ? 0 : 1);
    if ((s && s.v !== state.v) || sellos) await dbSet('state', state);
  } catch (e) { toast('No se pudieron leer los datos del aparato: ' + (e.message || e), true); }
  prevSnap = structuredClone(state);
  if (mxOn() || paOn()) guardarConex();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  $$('.tab').forEach((b) => { b.onclick = () => { ui.tab = b.dataset.tab === 'sanidad' ? ui.sanSeg : b.dataset.tab; renderAll(); window.scrollTo(0, 0); if (ui.tab === 'tiempo' && !tiempoAlDia()) cargarTiempo(); }; });
  $('#btnSettings').onclick = abrirAjustes;
  $('#mxStatus').onclick = abrirAjustes;
  $('#syncStatus').onclick = abrirAjustes;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen) closeSheet(); });
  $('#fab').onclick = () => {
    if (ui.tab === 'visitas') abrirVisitaForm();
    else if (ui.tab === 'trat') abrirTratForm();
    else if (ui.tab === 'plagas') abrirRegla(null);
    else if (ui.tab === 'org') abrirTareaForm(null, { cli: ui.oCli !== 'todos' ? ui.oCli : '', tipo: ui.oTipo !== 'Todos' && ui.oTipo !== 'Seguimiento' ? ui.oTipo : 'Visita' });
    else if (ui.cSeg === 'fichas') abrirNuevoCliente();
    else if (ui.cSeg === 'punt') abrirPuntualForm();
    else abrirAnadirAnio();
  };
  renderAll();
  tomarFoto();
  await contarFotos();
  // 1.5.1: primero se miran los informes de Planes de abonado y luego se junta con la hoja, para que las marcas
  // de «Enviado» suban a la hoja «Asesor» (y lleguen a la Vista única) en el mismo envío
  const alVolver = async () => { refreshMx({ auto: true }); try { await refreshPlanes({ auto: true }); } catch (_) {} runSync(); };
  window.addEventListener('online', alVolver);
  window.addEventListener('offline', renderStatus);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderSoon(); alVolver(); if (ui.tab === 'tiempo' && !tiempoAlDia()) cargarTiempo(); } });
  // Pestaña Tiempo a la vista: cada minuto se repinta (la hora en curso cambia) y cada 30 minutos se pide la previsión
  setInterval(() => { if (!document.hidden && ui.tab === 'tiempo') { if (!tiempoAlDia()) cargarTiempo(); else renderSoon(); } }, 60000);
  // Con la app a la vista, cada 3 minutos se recogen los cambios de los otros aparatos
  setInterval(() => { if (!document.hidden) { refreshPlanes({ auto: true }); runSync(); } }, 3 * 60000);
  alVolver();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!syncOn()) setTimeout(RG.completar, 4000); // con la hoja conectada, se hace al terminar de juntar
  setTimeout(RG.actualizar, 5000); // datos del Registro del MAPA, en segundo plano
}
init();
