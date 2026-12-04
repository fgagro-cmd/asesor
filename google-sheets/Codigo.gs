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
 * Pestaña «Lluvia» (1.6.0): cada hora se apunta la lluvia del día (de 00:00 a 24:00) de las estaciones de AEMET
 * de la zona de Mula, una fila por día y estación, para tener el histórico. La escribe solo este script (la app no
 * la toca). Para ponerlo en marcha ejecuta «instalarLluvia» una vez desde el editor.
 */

const CLAVE = 'CAMBIA-ESTA-CLAVE'; // debe ser idéntica a la que escribes en la app (⚙ Ajustes → Copia a la hoja «Asesor»)
const AEMET_API_KEY = 'PON-AQUI-TU-CLAVE-DE-AEMET'; // la que te llega por correo desde opendata.aemet.es (solo aquí, nunca en GitHub)

const PERMITIDAS = ['Clientes', 'Visitas', 'Tratamientos', 'Planes', 'Cobros', 'Trabajos puntuales', 'Tareas', 'Tareas hechas'];
const VERSION_MINIMA = '1.5.0'; // las versiones anteriores no conocen los trabajos puntuales ni las fincas puntuales y no deben subir la copia
const CAL_NOMBRE = 'Asesor';
const CAL_AVISO_MIN = 960; // 16 h antes de las 00:00 del domingo = el sábado a las 8:00
const PRIO_ICONO = { Alta: '🔴', Media: '🟠', Baja: '🟢' };
const TIPO_ICONO = { Visita: '📍', Seguimiento: '🔁', Tratamiento: '🧪', Plan: '📄', Otra: '📝' };
const COPIA = '_copia';
const CARPETA_FOTOS = 'Fotos de visitas';
const COLOR = '#1f5f3b';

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
  return { ok: true, estado: trozos.join(''), fecha: f instanceof Date ? f.toISOString() : String(f) };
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

/* ---------- Lluvia del día e histórico (pestaña «Lluvia») ----------
   AEMET da, por estación, los datos de cada hora de las últimas 24 h con la lluvia de la hora anterior. Cada hora se
   suman por día (de 00:00 a 24:00, hora de Madrid) y se guarda una fila por día y estación. Una fila solo se
   sustituye por otra con las mismas o más horas medidas, así el día de ayer no se pisa con un total a medias. */
const LLUVIA_HOJA = 'Lluvia';
const LLUVIA_TZ = 'Europe/Madrid';
const LLUVIA_CENTRO = { lat: 38.057, lon: -1.465 }; // entre Mula y Yéchar
const LLUVIA_KM = 10;                              // estaciones de AEMET con pluviómetro a menos de 10 km
const LLUVIA_CAB = ['Fecha', 'Estación', 'Id AEMET', 'Lluvia (mm, de 00 a 24 h)', 'Horas con dato', 'Actualizado'];

function estacionesLluvia_() {
  const c = cacheLeer_('lluvia-est'); if (c) return c;
  const todas = aemet_('/observacion/convencional/todas');
  const vistas = {};
  let cerca = null;
  (todas || []).forEach(function (o) {
    if (!o.idema || o.prec == null || o.lat == null || o.lon == null) return;
    const km = Math.round(kmEntre_(LLUVIA_CENTRO.lat, LLUVIA_CENTRO.lon, Number(o.lat), Number(o.lon)) * 10) / 10;
    const e = { idema: o.idema, ubi: o.ubi, km: km };
    if (km <= LLUVIA_KM) vistas[o.idema] = e;
    if (!cerca || km < cerca.km) cerca = e;
  });
  let L = Object.keys(vistas).map(function (k) { return vistas[k]; }).sort(function (a, b) { return a.km - b.km; });
  if (!L.length && cerca) L = [cerca];
  if (L.length) cacheGuardar_('lluvia-est', L, 21600);
  return L;
}

/* Datos horarios de AEMET → { 'aaaa-mm-dd': { mm, horas } } (cada dato es la lluvia de la hora anterior) */
function lluviaPorDia_(obs) {
  const vistos = {}, dias = {};
  (obs || []).forEach(function (o) {
    if (!o || o.prec == null || !o.fint) return;
    const s = String(o.fint);
    const t = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + 'Z');
    if (isNaN(t) || vistos[t.getTime()]) return;
    vistos[t.getTime()] = true;
    const d = Utilities.formatDate(new Date(t.getTime() - 60000), LLUVIA_TZ, 'yyyy-MM-dd');
    const x = dias[d] || (dias[d] = { mm: 0, horas: 0 });
    x.mm += Number(o.prec) || 0; x.horas++;
  });
  return dias;
}

function registrarLluvia() {
  const est = estacionesLluvia_();
  const sh = hoja(LLUVIA_HOJA);
  const tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  const dia = function (v) { return v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : String(v).slice(0, 10); };
  const filas = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, LLUVIA_CAB.length).getValues() : [];
  const pos = {};
  filas.forEach(function (r, i) { pos[dia(r[0]) + '|' + r[2]] = i; });
  const ahora = new Date();
  let errores = 0;
  est.forEach(function (e) {
    let obs = cacheLeer_('obs-' + e.idema);
    if (!obs) {
      try { obs = aemet_('/observacion/convencional/datos/estacion/' + encodeURIComponent(e.idema)); cacheGuardar_('obs-' + e.idema, obs, 600); }
      catch (err) { errores++; return; }
    }
    const dias = lluviaPorDia_(obs);
    Object.keys(dias).forEach(function (d) {
      const v = dias[d], k = d + '|' + e.idema;
      const fila = [aFecha(d), e.ubi, e.idema, Math.round(v.mm * 10) / 10, v.horas, ahora];
      if (k in pos) { if (v.horas >= Number(filas[pos[k]][4] || 0)) filas[pos[k]] = fila; }
      else { pos[k] = filas.length; filas.push(fila); }
    });
  });
  filas.sort(function (a, b) { const x = dia(b[0]).localeCompare(dia(a[0])); return x || String(a[1]).localeCompare(String(b[1])); });
  sh.clear();
  sh.getRange(1, 1, 1, LLUVIA_CAB.length).setValues([LLUVIA_CAB]).setFontWeight('bold').setBackground(COLOR).setFontColor('#ffffff');
  sh.setFrozenRows(1);
  if (filas.length) {
    sh.getRange(2, 1, filas.length, LLUVIA_CAB.length).setValues(filas);
    sh.getRange(2, 1, filas.length, 1).setNumberFormat('dd/mm/yyyy');
    sh.getRange(2, 4, filas.length, 1).setNumberFormat('0.0');
    sh.getRange(2, 6, filas.length, 1).setNumberFormat('dd/mm/yyyy hh:mm');
  }
  if (errores && errores === est.length) throw new Error('AEMET no ha dado datos de ninguna estación');
  return { ok: true, estaciones: est.length, filas: filas.length };
}

/* Ejecútala una vez desde el editor: crea el aviso de cada hora y apunta ya la lluvia de hoy y de ayer. */
function instalarLluvia() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'registrarLluvia') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('registrarLluvia').timeBased().everyHours(1).create();
  const r = registrarLluvia();
  Logger.log('Lluvia: ' + r.estaciones + ' estaciones de AEMET, ' + r.filas + ' filas en la pestaña «Lluvia». Se actualiza cada hora.');
}
