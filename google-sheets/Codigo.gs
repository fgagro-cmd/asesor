/**
 * Asesor · FG Agro · receptor para la hoja de Google «Asesor»
 *
 * Va pegado en el Apps Script de la hoja «Asesor» (Extensiones → Apps Script).
 * Recibe de la app el estado completo y lo refleja en estas pestañas:
 *   Clientes      -> clientes de asesoría: fincas, última visita, fincas que toca visitar, planes y cobros del año
 *   Visitas       -> una fila por cultivo visitado (la más reciente arriba), con enlaces a las fotos
 *   Tratamientos  -> una fila por producto de cada recomendación, en orden de mezcla
 *   Planes        -> planes de abonado enviados por cliente y mes (todos los años)
 *   Cobros        -> cobros por cliente y mes (todos los años); desde 1.5.0 también los trabajos puntuales
 *                    (columna «Concepto»: «Cuota» o «Puntual · tipo · finca · descripción»)
 *   Trabajos puntuales -> trabajos sueltos con precio cerrado (desde 1.5.0): fecha, cliente, finca, tipo, importe y cobro
 *   Tareas        -> tareas pendientes de Organización (desde 1.4.0), por semana
 *   Tareas hechas -> registro de tareas terminadas: semana prevista, día real y si fue en plazo (para la Vista única)
 *   _copia        -> copia completa para poder restaurar la app (oculta; no tocar)
 * Las fotos de las visitas se guardan en la carpeta «Fotos de visitas», junto a esta hoja, con una subcarpeta por cliente.
 *
 * IMPORTANTE: la hoja es un espejo. La app reescribe estas pestañas en cada envío,
 * así que no escribas dentro de ellas. Para tus cálculos usa otra pestaña u otro archivo.
 *
 * Desde Asesor 1.2.0 la copia (_copia) es la copia común de todos tus aparatos (móvil, tablet y ordenador):
 * cada aparato la baja («bajar»), la junta con lo suyo y la sube («subir») solo si nadie la ha cambiado
 * entretanto (número de revisión). Si alguien la cambió, le devuelve la nueva para que vuelva a juntar.
 *
 * Desde Asesor 1.4.0 las tareas de Organización con semana se copian al calendario de Google «Asesor»
 * (un evento de todo el día en el domingo de la semana, con aviso la víspera a las 8:00). Manda la app:
 * lo que se cambie a mano en Calendar se rehace en el siguiente envío. Permiso: ejecuta «autorizarCalendario».
 *
 * Desde Asesor 1.6.0 (pestaña «Tiempo») el script pide a AEMET OpenData la previsión horaria del municipio y el
 * último dato de la estación más cercana. Necesita tu clave de AEMET en AEMET_API_KEY (no la subas a GitHub) y el
 * permiso para conectar con servicios externos: ejecuta «probarAemet» una vez desde el editor.
 *
 * Desde Asesor 2.7.0 («Por confirmar» en Tratamientos) el script lee y escribe además en la hoja «Cuadernos de clientes 2027»,
 * la misma del panel «Cuadernos de campo»: qué clientes llevan cuaderno, sus tratamientos confirmados y las recetas cerradas.
 * La busca por su nombre en tu Drive: no la renombres. Nunca borra ni cambia un tratamiento ya anotado: solo añade.
 */

const CLAVE = 'CAMBIA-ESTA-CLAVE'; // debe ser idéntica a la que escribes en la app (⚙ Ajustes → Copia a la hoja «Asesor»)
const AEMET_API_KEY = 'PON-AQUI-TU-CLAVE-DE-AEMET'; // la que te llega por correo desde opendata.aemet.es (solo aquí, nunca en GitHub)

const PERMITIDAS = ['Clientes', 'Visitas', 'Tratamientos', 'Planes', 'Cobros', 'Trabajos puntuales', 'Tareas', 'Tareas hechas', 'Vigilancia'];
const VERSION_MINIMA = '1.5.0'; // las versiones anteriores no conocen los trabajos puntuales ni las fincas puntuales y no deben subir la copia
const CAL_NOMBRE = 'Asesor';
const CAL_AVISO_MIN = 960; // 16 h antes de las 00:00 del domingo = el sábado a las 8:00
const PRIO_ICONO = { Alta: '🔴', Media: '🟠', Baja: '🟢' };
const TIPO_ICONO = { Visita: '📍', Seguimiento: '🔁', Tratamiento: '🧪', Plan: '📄', Otra: '📝' };
const COPIA = '_copia';
const CARPETA_FOTOS = 'Fotos de visitas';
const COLOR = '#1f5f3b';
const CUADERNO = 'Cuadernos de clientes 2027';

function doGet() {
  return salida({ ok: true, mensaje: 'Asesor: receptor activo' });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return salida({ ok: false, error: 'petición no válida' }); }
  if (!req || req.clave !== CLAVE) return salida({ ok: false, error: 'clave' });
  try {
    if (req.accion === 'ping') return salida({ ok: true });
    if (req.accion === 'estado') return salida(leerEstado());
    if (req.accion === 'foto') return salida(guardarFoto(req));
    if (req.accion === 'tiempo') return salida(tiempo(req));
    if (req.accion === 'cuaderno') {
      const lock = LockService.getScriptLock();
      lock.waitLock(25000);
      try { return salida(cuaderno(req)); } finally { lock.releaseLock(); }
    }
    if (req.accion === 'bajar' || req.accion === 'subir' || req.accion === 'sincronizar') {
      // De uno en uno: nadie lee la copia mientras otro la está escribiendo
      const lock = LockService.getScriptLock();
      lock.waitLock(25000);
      try { return salida(req.accion === 'bajar' ? bajar() : req.accion === 'subir' ? subir(req) : sincronizar(req)); } finally { lock.releaseLock(); }
    }
    return salida({ ok: false, error: 'accion desconocida' });
  } catch (err) {
    return salida({ ok: false, error: String((err && err.message) || err) });
  }
}

function salida(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function hoja(nombre) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(nombre) || ss.insertSheet(nombre);
}

function aFecha(iso) {
  const tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  return Utilities.parseDate(String(iso).slice(0, 10), tz, 'yyyy-MM-dd');
}

function escribirTabla(t) {
  const cab = t.cabecera;
  const filas = (t.filas || []).map(function (r) {
    const x = r.slice(0, cab.length);
    while (x.length < cab.length) x.push('');
    (t.fechas || []).forEach(function (i) { if (x[i] && /^\d{4}-\d{2}-\d{2}/.test(String(x[i]))) x[i] = aFecha(x[i]); });
    return x;
  });
  const sh = hoja(t.nombre);
  sh.clear();
  sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold').setBackground(COLOR).setFontColor('#ffffff');
  sh.setFrozenRows(1);
  if (filas.length) {
    const rng = sh.getRange(2, 1, filas.length, cab.length);
    rng.setNumberFormat('@'); // primero texto: que Sheets no convierta nombres o dosis en fechas
    rng.setValues(filas);
    (t.formatos || []).forEach(function (f, i) { if (f) sh.getRange(2, i + 1, filas.length, 1).setNumberFormat(f); });
    // Las columnas de números se vuelven a escribir para que sean números de verdad
    (t.formatos || []).forEach(function (f, i) {
      if (!f) return;
      const col = filas.map(function (r) { return [r[i]]; });
      sh.getRange(2, i + 1, filas.length, 1).setValues(col);
    });
  }
  sh.autoResizeColumns(1, cab.length);
  return filas.length;
}

/* Versiones antiguas de la app (1.1 y anteriores): suben todo y pisan la copia. Si la copia ya es común
   (la ha subido la 1.2.0 o posterior), se rechaza para no pisar lo de los otros aparatos. */
function sincronizar(req) {
  if (revision() > 0) return { ok: false, error: 'Actualiza Asesor a la versión 1.2.0: cierra la app y vuelve a abrirla con conexión' };
  escribirTablas(req.tablas);
  guardarCopia(String(req.estado || ''), new Date().toISOString(), 0);
  return { ok: true, fecha: new Date().toISOString() };
}

/* Copia común + número de revisión */
function bajar() {
  const e = leerEstado();
  if (!e.ok) return { ok: true, estado: '', rev: 0, fecha: '' };
  return { ok: true, estado: e.estado, rev: revision(), fecha: e.fecha };
}

function versionMenor(a, b) {
  const x = String(a || '0').split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) < (y[i] || 0)) return true; if ((x[i] || 0) > (y[i] || 0)) return false; }
  return false;
}

function subir(req) {
  if (versionMenor(req.version, VERSION_MINIMA)) return { ok: false, error: 'Actualiza Asesor a la versión ' + VERSION_MINIMA + ': cierra la app y vuelve a abrirla con conexión' };
  const rev = revision();
  if (Number(req.base) !== rev) {
    // Otro aparato ha subido entretanto: se le devuelve la copia nueva para que vuelva a juntar
    const e = leerEstado();
    return { ok: false, conflicto: true, estado: e.ok ? e.estado : '', rev: rev };
  }
  if (!req.estado) return { ok: false, error: 'copia vacía' };
  escribirTablas(req.tablas);
  const fecha = new Date().toISOString();
  guardarCopia(String(req.estado), fecha, rev + 1);
  const res = { ok: true, rev: rev + 1, fecha: fecha };
  // El calendario va el último y aparte: si falla (por ejemplo, falta el permiso), la hoja ya está guardada
  if (Array.isArray(req.cal)) {
    try { res.calendario = sincronizarCalendario(req.cal); }
    catch (err) { res.calendario = { ok: false, error: String((err && err.message) || err) }; }
  }
  return res;
}

/* ---------- Calendario «Asesor» ---------- */
function calendarioAsesor() {
  const propios = CalendarApp.getCalendarsByName(CAL_NOMBRE).filter(function (c) { return c.isOwnedByMe(); });
  if (propios.length) return propios[0];
  return CalendarApp.createCalendar(CAL_NOMBRE, { timeZone: Session.getScriptTimeZone(), summary: 'Tareas de clientes de la app Asesor (las escribe la app; no edites aquí)' });
}

function textoEvento(t) {
  const l = [];
  l.push('Tipo: ' + t.tipo);
  if (t.cliente) l.push('Cliente: ' + t.cliente);
  if (t.finca) l.push('Finca: ' + t.finca);
  l.push('Prioridad: ' + t.prioridad);
  l.push('Semana hasta el domingo (fecha límite)');
  l.push('');
  l.push('Escrito por Asesor. No lo cambies aquí: manda la app.');
  l.push('[as:' + t.id + ']');
  return l.join('\n');
}

function tituloEvento(t) {
  const txt = t.texto || (t.tipo === 'Visita' ? 'Visitar ' + (t.finca || 'finca') : t.tipo === 'Plan' ? 'Plan de abonado' : t.tipo === 'Tratamiento' ? 'Tratamiento' : t.tipo);
  return (PRIO_ICONO[t.prioridad] || '') + ' ' + (TIPO_ICONO[t.tipo] || '') + ' ' + txt + (t.cliente ? ' · ' + t.cliente : '');
}

function sincronizarCalendario(tareas) {
  const cal = calendarioAsesor();
  const zona = Session.getScriptTimeZone();
  const ahora = Date.now();
  const existentes = {};
  cal.getEvents(new Date(ahora - 730 * 864e5), new Date(ahora + 730 * 864e5)).forEach(function (ev) {
    const m = /\[as:([^\]]+)\]/.exec(ev.getDescription() || '');
    if (m) (existentes[m[1]] = existentes[m[1]] || []).push(ev);
  });
  const quiero = {};
  let creados = 0, cambiados = 0, borrados = 0;
  const crear = function (titulo, dia, desc) {
    const ev = cal.createAllDayEvent(titulo, dia, { description: desc });
    ev.removeAllReminders();
    ev.addPopupReminder(CAL_AVISO_MIN);
  };
  tareas.forEach(function (t) {
    if (!t || !t.id || !t.limite) return;
    quiero[t.id] = true;
    const titulo = tituloEvento(t), desc = textoEvento(t);
    const dia = Utilities.parseDate(String(t.limite), zona, 'yyyy-MM-dd');
    const evs = existentes[t.id] || [];
    evs.slice(1).forEach(function (x) { x.deleteEvent(); borrados++; });
    if (!evs.length) { crear(titulo, dia, desc); creados++; return; }
    const ev = evs[0];
    let tocado = false;
    if (ev.getTitle() !== titulo) { ev.setTitle(titulo); tocado = true; }
    if (ev.getDescription() !== desc) { ev.setDescription(desc); tocado = true; }
    const mismoDia = ev.isAllDayEvent() && Utilities.formatDate(ev.getAllDayStartDate(), zona, 'yyyy-MM-dd') === t.limite;
    if (!mismoDia) {
      if (ev.isAllDayEvent()) ev.setAllDayDate(dia); else { ev.deleteEvent(); crear(titulo, dia, desc); }
      tocado = true;
    }
    if (tocado) cambiados++;
  });
  Object.keys(existentes).forEach(function (id) {
    if (!quiero[id]) existentes[id].forEach(function (ev) { ev.deleteEvent(); borrados++; });
  });
  return { ok: true, eventos: Object.keys(quiero).length, creados: creados, cambiados: cambiados, borrados: borrados };
}

/* Ejecútala una vez desde el editor (▶) para dar el permiso de Calendar y crear el calendario «Asesor». */
function autorizarCalendario() {
  const c = calendarioAsesor();
  Logger.log('Calendario listo: ' + c.getName());
}

function escribirTablas(lista) {
  const tablas = (lista || []).filter(function (t) { return t && PERMITIDAS.indexOf(t.nombre) > -1 && Array.isArray(t.cabecera); });
  tablas.forEach(function (t) { escribirTabla(t); });
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  PERMITIDAS.forEach(function (n, i) { const sh = ss.getSheetByName(n); if (sh) { ss.setActiveSheet(sh); ss.moveActiveSheet(i + 1); } });
}

function revision() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(COPIA);
  if (!sh) return 0;
  return Number(sh.getRange(1, 3).getValue()) || 0;
}

function guardarCopia(estado, fecha, rev) {
  const sh = hoja(COPIA);
  sh.clear();
  sh.getRange(1, 1, 1, 3).setValues([['Copia automática de Asesor (no editar ni borrar)', fecha, rev || 0]]);
  const trozos = [];
  for (let i = 0; i < estado.length; i += 40000) trozos.push([estado.substr(i, 40000)]);
  if (trozos.length) {
    const rng = sh.getRange(2, 1, trozos.length, 1);
    rng.setNumberFormat('@');
    rng.setValues(trozos);
  }
  sh.hideSheet();
}

function leerEstado() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(COPIA);
  if (!sh || sh.getLastRow() < 2) return { ok: false, error: 'sin copia' };
  const n = sh.getLastRow() - 1;
  const trozos = sh.getRange(2, 1, n, 1).getValues().map(function (r) { return String(r[0]); });
  const f = sh.getRange(1, 2).getValue();
  return { ok: true, estado: trozos.join(''), fecha: esFecha_(f) ? f.toISOString() : String(f) };
}

/* ---------- Fotos ---------- */
function carpeta(padre, nombre) {
  const it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : padre.createFolder(nombre);
}
function guardarFoto(req) {
  if (!req.base64) return { ok: false, error: 'foto vacía' };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const padres = DriveApp.getFileById(ss.getId()).getParents();
  const base = padres.hasNext() ? padres.next() : DriveApp.getRootFolder();
  let dest = carpeta(base, CARPETA_FOTOS);
  const cli = String(req.cliente || '').replace(/[\\/:*?"<>|]/g, ' ').trim();
  if (cli) dest = carpeta(dest, cli);
  const nombre = String(req.nombre || ('foto ' + req.k + '.jpg')).replace(/[\\/:*?"<>|]/g, ' ').trim();
  // Si ya se subió (reintento tras un corte), se devuelve la misma
  const previas = dest.getFilesByName(nombre);
  if (previas.hasNext()) { const f0 = previas.next(); return { ok: true, id: f0.getId(), url: f0.getUrl() }; }
  const blob = Utilities.newBlob(Utilities.base64Decode(req.base64), req.mime || 'image/jpeg', nombre);
  const f = dest.createFile(blob);
  return { ok: true, id: f.getId(), url: f.getUrl() };
}

/* Ejecuta esta función una vez desde el editor para dar los permisos (hoja y Drive). */
function autorizar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const padres = DriveApp.getFileById(ss.getId()).getParents();
  Logger.log('Hoja: ' + ss.getName() + ' · carpeta: ' + (padres.hasNext() ? padres.next().getName() : 'Mi unidad'));
}

/* ---------- Tiempo para tratamientos (1.6.0) ----------
   La app pide «tiempo» con el código de municipio (INE, 5 cifras) y las coordenadas del lugar. Se devuelve la
   previsión horaria de AEMET tal cual (la app la interpreta, así los cambios no obligan a tocar este script) y los
   datos de las últimas horas de la estación de AEMET más cercana. Caché: previsión 30 min, estación 10 min. */
const AEMET_URL = 'https://opendata.aemet.es/opendata/api';

function textoAemet_(r) {
  const ct = String((r.getHeaders() || {})['Content-Type'] || (r.getHeaders() || {})['content-type'] || '');
  const m = ct.match(/charset=([\w-]+)/i);
  return r.getContentText(m ? m[1] : 'ISO-8859-15');
}

/* AEMET responde en dos pasos: primero una dirección («datos») y después los datos. Hasta 3 intentos. */
function aemet_(ruta) {
  if (!AEMET_API_KEY || /PON-AQUI/.test(AEMET_API_KEY)) throw new Error('Falta tu clave de AEMET en el script (AEMET_API_KEY)');
  let ultimo = '';
  for (let i = 0; i < 3; i++) {
    if (i) Utilities.sleep(1500 * i);
    const r = UrlFetchApp.fetch(AEMET_URL + ruta + '?api_key=' + encodeURIComponent(AEMET_API_KEY), { muteHttpExceptions: true });
    const code = r.getResponseCode();
    if (code === 401) throw new Error('AEMET no acepta la clave: revisa AEMET_API_KEY');
    if (code !== 200) { ultimo = 'HTTP ' + code; continue; }
    let j; try { j = JSON.parse(textoAemet_(r)); } catch (e) { ultimo = 'respuesta no válida'; continue; }
    if (j.estado === 401) throw new Error('AEMET no acepta la clave: revisa AEMET_API_KEY');
    if (j.estado !== 200 || !j.datos) { ultimo = j.descripcion || ('estado ' + j.estado); continue; }
    const d = UrlFetchApp.fetch(j.datos, { muteHttpExceptions: true });
    if (d.getResponseCode() !== 200) { ultimo = 'datos HTTP ' + d.getResponseCode(); continue; }
    try { return JSON.parse(textoAemet_(d)); } catch (e) { ultimo = 'datos no válidos'; }
  }
  throw new Error('AEMET no responde (' + ultimo + '). Prueba en unos minutos.');
}

function cacheLeer_(k) {
  try { const v = CacheService.getScriptCache().get(k); return v ? JSON.parse(v) : null; } catch (e) { return null; }
}
function cacheGuardar_(k, v, seg) {
  try { CacheService.getScriptCache().put(k, JSON.stringify(v), seg); } catch (e) { /* demasiado grande para la caché: no pasa nada */ }
}

function kmEntre_(a1, o1, a2, o2) {
  const R = 6371, r = Math.PI / 180;
  const da = (a2 - a1) * r, dob = (o2 - o1) * r;
  const x = Math.sin(da / 2) * Math.sin(da / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dob / 2) * Math.sin(dob / 2);
  return 2 * R * Math.asin(Math.sqrt(x));
}

/* Estación de AEMET más cercana que mide temperatura, humedad y viento (se busca una vez cada 6 h) */
function estacionCercana_(lat, lon) {
  const k = 'est-' + lat.toFixed(3) + ',' + lon.toFixed(3);
  const c = cacheLeer_(k); if (c) return c;
  const todas = aemet_('/observacion/convencional/todas');
  let best = null;
  (todas || []).forEach(function (o) {
    if (o.ta == null || o.hr == null || o.vv == null || o.lat == null || o.lon == null) return;
    const km = kmEntre_(lat, lon, Number(o.lat), Number(o.lon));
    if (!best || km < best.km) best = { idema: o.idema, ubi: o.ubi, lat: Number(o.lat), lon: Number(o.lon), alt: o.alt, km: Math.round(km * 10) / 10 };
  });
  if (!best) throw new Error('no hay estaciones con datos');
  cacheGuardar_(k, best, 21600);
  return best;
}

function tiempo(req) {
  const mun = String(req.municipio || '').replace(/\D/g, '');
  if (!/^\d{5}$/.test(mun)) return { ok: false, error: 'Municipio no válido' };
  const out = { ok: true, municipio: mun, fecha: new Date().toISOString() };
  let pred = cacheLeer_('pred-' + mun);
  if (!pred) { pred = aemet_('/prediccion/especifica/municipio/horaria/' + mun); cacheGuardar_('pred-' + mun, pred, 1800); }
  out.pred = pred;
  const lat = Number(req.lat), lon = Number(req.lon);
  if (isFinite(lat) && isFinite(lon)) {
    try {
      const est = estacionCercana_(lat, lon);
      let obs = cacheLeer_('obs-' + est.idema);
      if (!obs) { obs = aemet_('/observacion/convencional/datos/estacion/' + encodeURIComponent(est.idema)); cacheGuardar_('obs-' + est.idema, obs, 600); }
      out.estacion = est;
      out.obs = (obs || []).slice(-6);
    } catch (e) { out.obsError = String((e && e.message) || e); }
  }
  return out;
}

/* Ejecútala una vez desde el editor: da el permiso de conectar con AEMET y comprueba la clave. Mira el registro. */
function probarAemet() {
  const r = tiempo({ municipio: '30029', lat: 38.0406, lon: -1.4863 });
  const p = Array.isArray(r.pred) ? r.pred[0] : r.pred;
  Logger.log('Previsión de ' + (p && p.nombre) + ' elaborada ' + (p && p.elaborado) + ' · días: ' + ((p && p.prediccion && p.prediccion.dia) || []).length);
  Logger.log(r.estacion ? 'Estación más cercana: ' + r.estacion.ubi + ' (' + r.estacion.idema + ') a ' + r.estacion.km + ' km' : 'Sin estación: ' + r.obsError);
}

/* ---------- Cuadernos de campo de los clientes (2.7.0) ----------
   La app manda los cambios que tiene en cola («ops») y recibe la hoja al día. Repetir un envío no duplica nada:
   cada tratamiento lleva su identificador. Si la receta ya se confirmó en otro sitio (el panel u otro aparato),
   no se escribe: se devuelve «conflicto» y lo decide Francis en la app.
     cli       -> lleva cuaderno o no (pestaña Cuadernos, columna Activo; la misma lista que «＋ Cliente» del panel)
     trat      -> tratamiento confirmado, una fila por producto (Tratamientos, 36 columnas) y cierre de su receta
     rec       -> receta cerrada («ok») o descartada («no»)
     recuperar -> quita la marca de descartada */
const COLS_TRAT = 36;

function libroCuaderno_() {
  const it = DriveApp.getFilesByName(CUADERNO), xs = [];
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed() && f.getMimeType() === MimeType.GOOGLE_SHEETS) xs.push(f); }
  if (!xs.length) throw new Error('No encuentro la hoja «' + CUADERNO + '» en tu Drive');
  if (xs.length > 1) throw new Error('Hay ' + xs.length + ' hojas que se llaman «' + CUADERNO + '»: deja solo una con ese nombre');
  return SpreadsheetApp.open(xs[0]);
}
/* Para comprobarlo desde el editor: elige probarCuaderno → Ejecutar. No escribe nada en la hoja */
function probarCuaderno() {
  const r = cuaderno({ ops: [] }).datos;
  Logger.log('Cuaderno de campo: ' + r.cuadernos.length + ' cliente(s) en la lista y ' + r.trats.length + ' línea(s) de tratamientos. Todo bien.');
}
function hojaC_(ss, nombre) {
  const sh = ss.getSheetByName(nombre);
  if (!sh) throw new Error('Falta la pestaña «' + nombre + '» en «' + CUADERNO + '»');
  return sh;
}
/* Filas desde la 2, con las fechas como texto AAAA-MM-DD */
function esFecha_(v) { return Object.prototype.toString.call(v) === '[object Date]'; }
function filasC_(ss, nombre, cols) {
  const sh = hojaC_(ss, nombre), n = sh.getLastRow() - 1, tz = ss.getSpreadsheetTimeZone();
  if (n < 1) return [];
  return sh.getRange(2, 1, n, cols).getValues().map(function (r) {
    return r.map(function (v) { return esFecha_(v) ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v; });
  });
}
/* Añade en la primera fila libre según la columna A (igual que el panel) */
function anadirC_(ss, nombre, filas, fechas) {
  const sh = hojaC_(ss, nombre), tz = ss.getSpreadsheetTimeZone(), cols = filas[0].length;
  const a = sh.getLastRow() ? sh.getRange(1, 1, sh.getLastRow(), 1).getValues() : [];
  let n = a.length;
  while (n > 0 && String(a[n - 1][0]) === '') n--;
  const falta = n + filas.length - sh.getMaxRows();
  if (falta > 0) sh.insertRowsAfter(sh.getMaxRows(), falta);
  sh.getRange(n + 1, 1, filas.length, cols).setValues(filas.map(function (r) {
    return r.map(function (v, i) {
      if (v === '' || v == null) return '';
      if (typeof v === 'number') return v;
      if (fechas.indexOf(i) > -1 && /^\d{4}-\d{2}-\d{2}$/.test(v)) return Utilities.parseDate(v, tz, 'yyyy-MM-dd');
      return "'" + v; // texto: que Sheets no convierta un nº de registro o una hora en otra cosa
    });
  }));
  fechas.forEach(function (i) { sh.getRange(n + 1, i + 1, filas.length, 1).setNumberFormat('dd/mm/yyyy'); });
  SpreadsheetApp.flush();
}
function normC_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function cuaderno(req) {
  const ss = libroCuaderno_(), res = [];
  (req.ops || []).forEach(function (op) {
    let r;
    try { r = opCuaderno_(ss, op); } catch (err) { r = { ok: false, error: String((err && err.message) || err) }; }
    r.id = op.id;
    res.push(r);
  });
  const con = function (r) { return String(r[0]) !== ''; };
  return {
    ok: true, res: res, datos: {
      fecha: new Date().toISOString(),
      cuadernos: filasC_(ss, 'Cuadernos', 4).filter(con),
      trats: filasC_(ss, 'Tratamientos', COLS_TRAT).filter(con),
      recetas: filasC_(ss, 'Recetas', 4).filter(con),
      parcelas: filasC_(ss, 'Parcelas', 13).filter(con),
      personal: filasC_(ss, 'Personal y equipos', 3).filter(con),
    },
  };
}

function opCuaderno_(ss, op) {
  const hoyC = Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  if (op.k === 'cli') {
    if (!op.mid) return { ok: false, error: 'falta el cliente' };
    const i = filasC_(ss, 'Cuadernos', 4).findIndex(function (r) { return String(r[0]) === op.mid; });
    if (i > -1) hojaC_(ss, 'Cuadernos').getRange(i + 2, 4).setValue(op.activo ? 'Sí' : 'No');
    else if (op.activo) anadirC_(ss, 'Cuadernos', [[op.mid, op.nombre || '', op.desde || hoyC, 'Sí']], [2]);
    return { ok: true };
  }
  const recs = filasC_(ss, 'Recetas', 4), rec = op.rid ? recs.findIndex(function (r) { return String(r[0]) === op.rid; }) : -1;
  const cerrar = function (est) { if (op.rid && rec < 0) anadirC_(ss, 'Recetas', [[op.rid, op.mid, est, hoyC]], [3]); };
  if (op.k === 'rec') {
    if (!op.rid) return { ok: false, error: 'falta la receta' };
    cerrar(op.est === 'no' ? 'no' : 'ok');
    return { ok: true };
  }
  if (op.k === 'recuperar') {
    if (rec > -1 && String(recs[rec][2]) === 'no') hojaC_(ss, 'Recetas').getRange(rec + 2, 1, 1, 4).clearContent();
    return { ok: true };
  }
  if (op.k === 'trat') {
    const fs = op.filas;
    if (!op.tid || !op.mid || !Array.isArray(fs) || !fs.length || fs.some(function (f) { return !Array.isArray(f) || f.length !== COLS_TRAT || f[0] !== op.tid || f[2] !== op.mid; })) return { ok: false, error: 'tratamiento no válido' };
    const ts = filasC_(ss, 'Tratamientos', COLS_TRAT);
    if (!ts.some(function (r) { return String(r[0]) === op.tid; })) {
      if (!op.forzar) {
        if (rec > -1) return { ok: false, conflicto: String(recs[rec][2]) === 'no' ? 'descartada' : 'cerrada' };
        const ya = ts.some(function (r) { return op.rid && String(r[26]) === op.rid && r[28] !== 'Anulado' && r[4] === fs[0][4] && normC_(r[5]) === normC_(fs[0][5]) && normC_(r[8]) === normC_(fs[0][8]); });
        if (ya) return { ok: false, conflicto: 'repetido' };
      }
      anadirC_(ss, 'Tratamientos', fs, [4, 29]);
    }
    if (op.cerrar) cerrar('ok');
    return { ok: true };
  }
  return { ok: false, error: 'cambio desconocido' };
}
