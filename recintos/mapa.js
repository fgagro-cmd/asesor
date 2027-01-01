'use strict';
/* Recintos para el cuaderno de campo. Consulta los servicios públicos del FEGA (sigpac-hubcloud.es) y copia una tabla que lee el panel «Cuadernos de campo».
   No guarda datos: solo recuerda la última provincia y el último municipio elegidos. */
(() => {
const H = 'https://sigpac-hubcloud.es/', CD = H + 'ogcapi/collections/cultivo_declarado/items?f=json&limit=500', $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const es = (n, d = 2) => (Number.isFinite(n) ? n.toLocaleString('es-ES', { maximumFractionDigits: d, useGrouping: false }) : '');
const frase = (s) => { s = String(s || '').trim().toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
const PARTES = ['provincia', 'municipio', 'agregado', 'zona', 'poligono', 'parcela', 'recinto'], refDe = (p) => PARTES.map((k) => p[k]).join(':'), corta = (r) => r.split(':').slice(4).join(':');
const lee = (k, d) => { try { return localStorage.getItem('recintos-' + k) || d; } catch (_) { return d; } }, pon = (k, v) => { try { localStorage.setItem('recintos-' + k, v); } catch (_) { /* nada */ } };
async function json(u) {
  let r; try { r = await fetch(u); } catch (_) { throw Error('El servicio del FEGA no responde. Mira si tienes conexión y prueba otra vez.'); }
  if (!r.ok) throw Error(`El servicio del FEGA ha dado un error (${r.status}). Prueba más tarde.`);
  const j = await r.json(); if (j && j.error) throw Error('El servicio del FEGA no ha podido hacer la consulta.'); return j;
}
const msg = (t, err) => { $('#msg').innerHTML = t ? `<div class="caja ${err ? 'err' : ''}">${t}</div>` : ''; };
let prod = null; const productos = () => (prod = prod || json(H + 'codigossigpac/cod_producto.json').then((j) => new Map(j.codigos.map((c) => [+c.codigo, frase(c.descripcion)])), (e) => { prod = null; throw e; }));
let usos = null; const losUsos = () => (usos = usos || json(H + 'codigossigpac/cod_uso_sigpac.json').then((j) => new Map(j.codigos.map((c) => [c.codigo, frase(c.descripcion)])), () => { usos = null; return new Map(); }));

/* ---------- Mapa ---------- */
const mapa = L.map('mapa', { zoomControl: false, maxZoom: 20 }).setView([+lee('lat', 38.04), +lee('lng', -1.49)], +lee('z', 13)); L.control.zoom({ position: 'topright' }).addTo(mapa);
L.tileLayer('https://www.ign.es/wmts/pnoa-ma?layer=OI.OrthoimageCoverage&style=default&tilematrixset=GoogleMapsCompatible&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image/jpeg&TileMatrix={z}&TileCol={x}&TileRow={y}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'PNOA © IGN · SIGPAC © FEGA' }).addTo(mapa);
const fondo = L.geoJSON(null, { style: { color: '#ff4dff', weight: 1.5, fillOpacity: 0.02 }, onEachFeature: (f, l) => { l.bindTooltip(corta(refDe(f.properties)), { sticky: true }); l.on('click', () => tocar(refDe(f.properties))); } }).addTo(mapa);
const marcas = new Map(); // ref -> polígono elegido
/* Aviso sobre el propio mapa: sin él, si el FEGA no contesta o el mapa está lejos, solo se ve la foto y no se sabe por qué */
const aviso = (t, otra) => { const a = $('#aviso'); a.hidden = !t; a.innerHTML = t ? `<span>${esc(t)}</span>${otra ? '<button class="btn" id="otra">Probar otra vez</button>' : ''}` : ''; };
const ESPERA = 25000; // ms que se espera al FEGA antes de avisar
let nMapa = 0, corte = null;
async function verRecintos() {
  const c = mapa.getCenter(); pon('lat', c.lat.toFixed(5)); pon('lng', c.lng.toFixed(5)); pon('z', mapa.getZoom());
  const n = ++nMapa; if (corte) corte.abort(); corte = null;
  if (mapa.getZoom() < 16) { fondo.clearLayers(); return aviso('Acerca el mapa para ver los recintos.'); }
  const b = mapa.getBounds(), ct = corte = new AbortController(), reloj = setTimeout(() => ct.abort(), ESPERA);
  aviso('Cargando recintos del SIGPAC…');
  try {
    const r = await fetch(`${H}ogcapi/collections/recintos/items?f=json&limit=800&bbox=${[b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((x) => x.toFixed(6)).join(',')}`, { signal: ct.signal });
    if (!r.ok) throw Error(r.status); const j = await r.json(); if (n !== nMapa) return;
    fondo.clearLayers(); fondo.addData(j); for (const l of marcas.values()) l.bringToFront();
    aviso((j.features || []).length ? '' : 'El SIGPAC no tiene recintos en esta zona.');
  } catch (_) { if (n === nMapa) aviso(navigator.onLine === false ? 'Sin conexión: no se pueden cargar los recintos.' : 'El servicio del SIGPAC (FEGA) no contesta ahora mismo.', true); } finally { clearTimeout(reloj); }
}
$('#aviso').addEventListener('click', (e) => { if (e.target.id === 'otra') verRecintos(); });
mapa.on('moveend', () => { clearTimeout(verRecintos.t); verRecintos.t = setTimeout(verRecintos, 250); });
function anillos(wkt) { // POLYGON y MULTIPOLYGON → [[[lat,lng]…]…]
  return (String(wkt).match(/\([^()]+\)/g) || []).map((a) => a.slice(1, -1).split(',').map((p) => p.trim().split(/\s+/).map(Number)).map(([x, y]) => [y, x]));
}
function pinta(ref, wkt) {
  if (marcas.has(ref) || !wkt) return; const l = L.polygon(anillos(wkt).map((a) => [a]), { color: '#ffe14d', weight: 3, fillColor: '#5bb685', fillOpacity: 0.35 }).addTo(mapa); l.bindTooltip(corta(ref), { sticky: true }); l.on('click', () => tocar(ref)); marcas.set(ref, l);
}
const encuadra = (rs) => { const g = rs.map((r) => marcas.get(r)).filter(Boolean); if (g.length) mapa.fitBounds(L.featureGroup(g).getBounds(), { padding: [30, 30], maxZoom: 18 }); };

/* ---------- Lista ---------- */
let filas = []; // una por recinto y cultivo: { ref, cultivo, ha, riego, uso, hs, zv, exp, si }
const orden = (a, b) => { const x = a.ref.split(':'), y = b.ref.split(':'); for (let i = 0; i < 7; i++) if (+x[i] !== +y[i]) return x[i] - y[i]; return a.cultivo.localeCompare(b.cultivo); };
function dibuja() {
  $('#lis').innerHTML = filas.map((f, i) => `<li><input type="checkbox" id="c${i}" data-c="${i}" ${f.si ? 'checked' : ''} aria-label="Incluir ${esc(corta(f.ref))} ${esc(f.cultivo)}"><button class="v" data-v="${i}"><b>${esc(corta(f.ref))}</b> · ${esc(f.cultivo || 'Sin cultivo declarado')}<small>${es(f.ha)} ha${f.riego ? ' · ' + esc(f.riego.toLowerCase()) : ''}${f.uso ? ` · ${esc(f.uso)}` : ''}${f.zv === 'Sí' ? ' · zona vulnerable' : ''}</small></button><button class="q" data-q="${i}" aria-label="Quitar ${esc(corta(f.ref))} ${esc(f.cultivo)}">✕</button></li>`).join('');
  const s = filas.filter((f) => f.si); $('#pie').hidden = !filas.length; $('#cop').disabled = $('#des').disabled = !s.length;
  $('#tot').textContent = `${s.length} ${s.length === 1 ? 'línea' : 'líneas'} · ${new Set(s.map((f) => f.ref)).size} recintos · ${es(s.reduce((t, f) => t + (f.ha || 0), 0))} ha`;
  for (const [r, l] of marcas) if (!filas.some((f) => f.ref === r)) { l.remove(); marcas.delete(r); }
}
/* Datos de un recinto: superficie, uso y zona vulnerable. Con las líneas declaradas que se le pasen, o consultándolas */
async function recinto(ref, decl) {
  const p = ref.split(':'), q = PARTES.map((k, i) => `${k}=${p[i]}`).join('&');
  const [info, dec, nit, ps, us] = await Promise.all([json(`${H}servicioconsultassigpac/query/recinfo/${p.join('/')}.json`), decl || json(`${CD}&${q}`).then((j) => j.features.map((f) => f.properties)), json(`${H}servicioconsultassigpac/intersection/nitratos/${p.join('/')}.json`).then((x) => (Array.isArray(x) ? (x.length ? 'Sí' : 'No') : ''), () => ''), productos(), losUsos()]);
  const x = Array.isArray(info) && info[0]; if (!x && !dec.length) throw Error(`No encuentro el recinto ${ref} en el SIGPAC.`);
  const base = { ref, uso: x ? us.get(x.uso_sigpac) || x.uso_sigpac || '' : '', cod: x ? x.uso_sigpac || '' : '', hs: x ? x.superficie : NaN, zv: nit, si: true };
  if (x) pinta(ref, x.wkt);
  const cul = dec.filter((d) => +d.parc_producto > 0);
  return cul.length ? cul.map((d) => ({ ...base, cultivo: ps.get(+d.parc_producto) || `Cultivo ${d.parc_producto}`, ha: d.parc_supcult / 1e4, riego: d.parc_sistexp === 'R' ? 'Regadío' : d.parc_sistexp === 'S' ? 'Secano' : '', exp: d.exp_num || '', prov: d.exp_provincia })) : [{ ...base, cultivo: '', ha: base.hs, riego: '', exp: '' }];
}
const pon1 = (fs) => { for (const f of fs) if (!filas.some((g) => g.ref === f.ref && g.cultivo === f.cultivo && g.ha === f.ha)) filas.push(f); filas.sort(orden); };
const yendo = new Set();
let tanda = 0; // sube al borrar todo: lo que aún se estuviera leyendo ya no se añade
async function tocar(ref) {
  if (yendo.has(ref)) return; if (filas.some((f) => f.ref === ref)) { filas = filas.filter((f) => f.ref !== ref); msg(''); return dibuja(); }
  const n = tanda; yendo.add(ref); msg('Consultando el recinto…');
  try {
    const fs = await recinto(ref); if (n !== tanda) return dibuja(); pon1(fs); dibuja(); const ex = [...new Set(fs.filter((f) => f.exp).map((f) => f.prov + '|' + f.exp))].filter((e) => !hechos.has(e));
    msg(`<p>Añadido <b>${esc(corta(ref))}</b>. Tócalo otra vez para quitarlo.</p>${ex.map((e) => `<button class="btn" data-e="${esc(e)}">Traer el resto de esa PAC</button>`).join('')}`);
  } catch (e) { if (n === tanda) msg(esc(e.message), true); } finally { if (n === tanda) yendo.delete(ref); }
}
const verLista = () => { $('#pan').scrollTop = $('#msg').offsetTop - $('#pan').offsetTop - 10; }; // en el móvil, la lista queda a la vista
const hechos = new Set(); // expedientes ya traídos
async function varios(cola) { // [ref, líneas declaradas si ya se tienen]; devuelve las que fallan, o null si entre tanto se ha borrado todo
  const fallo = [], tot = cola.length, n = tanda; let k = 0;
  await Promise.all(Array.from({ length: 5 }, async () => { while (cola.length && n === tanda) { const [r, xs] = cola.shift(); try { const fs = await recinto(r, xs); if (n !== tanda) return; filas = filas.filter((f) => f.ref !== r); pon1(fs); } catch (_) { fallo.push(r); } if (n === tanda) msg(`Leyendo recintos: ${++k} de ${tot}`); } }));
  if (n !== tanda) { dibuja(); return null; }
  return fallo;
}
/* Referencias que hay en un texto: el XML del croquis del visor SIGPAC o cualquier lista con las siete cifras */
function refsDe(t) {
  t = String(t || ''); const o = new Set(), pon = (p) => { if (p.length === 7 && p.every((x) => /^\d+$/.test(x)) && +p[0] >= 1 && +p[0] <= 52) o.add(p.map(Number).join(':')); };
  if (/<LINEA_DECLARACION/i.test(t)) for (const l of new DOMParser().parseFromString(t, 'text/xml').getElementsByTagName('LINEA_DECLARACION')) pon(['PROV', 'MUN_CAT', 'AGREGADO', 'ZONA', 'POLIGONO', 'PARCELA', 'RECINTO'].map((k) => { const e = l.getElementsByTagName(k)[0]; return e ? e.textContent.trim() : ''; }));
  else for (const m of t.matchAll(/(?<![\d:])(\d{1,2}([:\-/])\d{1,3}(?:\2\d+){5})(?![\d:])/g)) pon(m[1].split(m[2]));
  return [...o];
}
async function completar(t) {
  const rs = refsDe(t); if (!rs.length) return msg('Ahí no veo ningún recinto.', true); if (rs.length > 300) return msg('Son demasiados recintos de una vez: hazlo por partes (300 como mucho).', true);
  const fallo = await varios(rs.map((r) => [r])); if (!fallo) return; const n = rs.length - fallo.length; dibuja(); encuadra(rs); verLista();
  msg(`${n ? `<p><b>${n} ${n === 1 ? 'recinto completado' : 'recintos completados'}.</b> Pulsa «Copiar recintos» y pégalo en el cuaderno o en el plan de abonado.</p>` : ''}${fallo.length ? `<p>No se pudieron leer: ${esc(fallo.map(corta).join(', '))}. Prueba otra vez.</p>` : ''}`, !!fallo.length);
}
async function expediente(num, prov) {
  const n0 = String(num).replace(/\D/g, ''); if (n0.length < 4) return msg('Escribe el nº de expediente de la solicitud única.', true);
  const v = tanda; msg('Buscando la declaración…');
  try {
    let ds = [], n = n0; for (const t of [...new Set([n0, n0.slice(-8)])]) { ds = (await json(`${CD}&exp_num=${t}&exp_provincia=${prov}`)).features.map((f) => f.properties); n = t; if (ds.length) break; }
    if (v !== tanda) return;
    if (!ds.length) return msg('No sale ninguna parcela con ese número. Revisa la provincia (en «Buscar una parcela») o búscala en el mapa y pulsa «Traer el resto de esa PAC».', true);
    const g = new Map(); let sin = 0; for (const d of ds) { if (!(+d.parc_producto > 0)) { sin++; continue; } const r = refDe(d); if (!g.has(r)) g.set(r, []); g.get(r).push(d); }
    const fallo = await varios([...g]); if (!fallo) return;
    dibuja(); encuadra([...g.keys()]); verLista(); if (!fallo.length) hechos.add(prov + '|' + n);
    msg(`<p><b>${g.size - fallo.length} recintos</b> de su PAC. Desmarca los que no lleves tú.</p>${sin ? `<p class="s">${sin} ${sin === 1 ? 'línea' : 'líneas'} sin cultivo (caminos y similares) no se ${sin === 1 ? 'trae' : 'traen'}.</p>` : ''}${fallo.length ? `<p>No se pudieron leer: ${esc(fallo.map(corta).join(', '))}. Pulsa «Traer» otra vez.</p>` : ''}`, !!fallo.length);
  } catch (e) { if (v === tanda) msg(esc(e.message), true); }
}
async function parcela() {
  const v = ['po', 'pa', 're'].map((k) => $('#' + k).value.trim()), pr = $('#pr').value, mu = $('#mu').value; if (!/^\d+$/.test(v[0]) || !/^\d+$/.test(v[1])) return msg('Pon el polígono y la parcela.', true);
  msg('Buscando la parcela…');
  try {
    const j = (await json(`${H}servicioconsultassigpac/query/recinfoparc/${pr}/${mu}/0/0/${v[0]}/${v[1]}.json`)); const xs = (Array.isArray(j) ? j : []).filter((x) => !v[2] || String(x.recinto) === v[2]); if (!xs.length) return msg('No encuentro esa parcela en el SIGPAC.', true);
    mapa.fitBounds(xs.flatMap((x) => anillos(x.wkt).flat()), { padding: [30, 30], maxZoom: 18 }); if (mapa.getZoom() < 16) mapa.setZoom(16); msg('Toca en el mapa los recintos que quieras.'); if (v[2]) await tocar(refDe(xs[0]));
  } catch (e) { msg(esc(e.message), true); }
}

/* Vaciar la lista y el mapa para empezar con otro cliente, sin abrir otra pestaña. El mapa se queda donde está */
let borrado = null; // lo último que se borró, por si fue sin querer
function borrar() {
  borrado = { filas, marcas: [...marcas], hechos: [...hechos] }; tanda++; yendo.clear(); hechos.clear(); filas = [];
  for (const k of ['exp', 'po', 'pa', 're', 'txt']) $('#' + k).value = '';
  dibuja(); verLista(); msg('<p><b>Lista vacía.</b> Ya puedes elegir los recintos de otro cliente.</p><button class="btn" id="desh">Deshacer</button>');
}
function deshacer() {
  if (!borrado) return; for (const [r, l] of borrado.marcas) if (!marcas.has(r)) { l.addTo(mapa); marcas.set(r, l); }
  for (const h of borrado.hechos) hechos.add(h); pon1(borrado.filas); borrado = null; dibuja(); msg('Recintos recuperados.');
}
$('#bor').onclick = borrar; $('#msg').addEventListener('click', (e) => { if (e.target.id === 'desh') deshacer(); });

/* ---------- Salida ---------- */
const CAB = ['Recinto SIGPAC', 'Cultivo', 'Superficie (ha)', 'Riego', 'Zona vulnerable', 'Uso SIGPAC', 'Superficie SIGPAC (ha)', 'Origen'];
const tabla = (sep) => [CAB, ...filas.filter((f) => f.si).map((f) => [f.ref, f.cultivo, es(f.ha, 4), f.riego, f.zv, f.cod, es(f.hs, 4), f.exp ? 'PAC' : 'SIGPAC'])].map((r) => r.map((c) => String(c ?? '').replace(/[\t\n;]/g, ' ')).join(sep)).join('\n');
$('#cop').onclick = async () => {
  const t = tabla(';'); let ok = false; try { await navigator.clipboard.writeText(t); ok = true; } catch (_) { const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); try { ok = document.execCommand('copy'); } catch (_) { /* nada */ } a.remove(); }
  msg(ok ? '<p><b>Copiado.</b> Vuelve y pégalo: en el cuaderno, Fincas › Traer recintos; en Planes de abonado, Finca › Pegar recintos.</p>' : 'No se pudo copiar. Usa «Fichero».', !ok);
};
$('#des').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + tabla(';')], { type: 'text/csv' })); a.download = 'recintos.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };

/* ---------- Arranque ---------- */
document.addEventListener('click', (e) => { const t = e.target.closest('button'); if (!t) return; const d = t.dataset; if (d.q) { filas.splice(+d.q, 1); dibuja(); } else if (d.v) encuadra([filas[+d.v].ref]); else if (d.e) { const [p, n] = d.e.split('|'); expediente(n, p); } });
$('#lis').addEventListener('change', (e) => { if (e.target.dataset.c) { filas[+e.target.dataset.c].si = e.target.checked; const i = e.target.id; dibuja(); $('#' + i).focus(); } });
$('#fc').onsubmit = (e) => { e.preventDefault(); completar($('#txt').value); }; $('#fich').onchange = (e) => { const f = e.target.files[0]; if (f) f.text().then(completar, () => msg('No se pudo leer el fichero.', true)); e.target.value = ''; };
$('#fe').onsubmit = (e) => { e.preventDefault(); expediente($('#exp').value, $('#pr').value || 30); }; $('#fs').onsubmit = (e) => { e.preventDefault(); parcela(); };
const sel = (el, cs, v) => { el.innerHTML = cs.map((c) => `<option value="${esc(c.codigo)}" ${String(c.codigo) === String(v) ? 'selected' : ''}>${esc(c.descripcion)}</option>`).join(''); };
async function municipios() { const p = $('#pr').value; try { const j = await json(`${H}codigossigpac/municipio${p}.json`); sel($('#mu'), [...j.codigos].sort((a, b) => a.descripcion.localeCompare(b.descripcion)), p === '30' ? lee('mu', 29) : lee('mu', '')); } catch (e) { msg(esc(e.message), true); } }
$('#pr').onchange = () => { pon('pr', $('#pr').value); municipios(); }; $('#mu').onchange = () => pon('mu', $('#mu').value);
// El panel abre esta página con los recintos en la dirección (#r=…): se completan solos
const deEnlace = () => { const m = /^#r=(.+)/.exec(location.hash); if (!m) return; history.replaceState(null, '', location.pathname); completar(decodeURIComponent(m[1]).replace(/,/g, ' ')); }; addEventListener('hashchange', deEnlace); deEnlace();
sel($('#pr'), [{ codigo: 30, descripcion: 'MURCIA' }], 30); verRecintos();
json(H + 'codigossigpac/provincia.json').then((j) => sel($('#pr'), j.codigos, lee('pr', 30)), () => {}).then(municipios);
})();
