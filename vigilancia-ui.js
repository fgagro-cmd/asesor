'use strict';
/* Pantallas de la vigilancia: Resumen, visita y editor del protocolo. Usa las funciones de app.js. */
const mesVG = (n) => VG.MESES[n - 1];
const capVG = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ETQ_VG = { empieza: 'empieza', activo: 'sigue', prepara: 'prepara' };
const antTxt = (a) => 'Ya salió el ' + fF(a.fecha) + ' (' + a.nombre + ', ' + a.nivel + ')';

/* ----- Resumen ----- */
function htmlVigilancia() {
  const L = VG.resumen(state, fincasEst(), hoy()), m = HOYM().m + 1;
  const fila = (x) => `<button class="mini" data-vg="${esc(x.r.id)}"><div><div class="name">${esc(x.r.plaga)}</div><div class="sub">${esc(VG.GRUPOS[x.r.grupo].nombre + ' · ' + plural(x.fincas.length, 'finca', 'fincas'))}${x.nAnt ? ` · <b class="neg">${plural(x.nAnt, 'con antecedente', 'con antecedentes')}</b>` : ''}</div></div><span class="vg-tag ${x.e}">${ETQ_VG[x.e]}</span></button>`;
  const arriba = L.filter((x) => x.e !== 'activo' || x.nAnt), resto = L.filter((x) => x.e === 'activo' && !x.nAnt);
  let html = `<div class="sec vg-sec"><h3 class="rsec">Vigilar en ${mesVG(m)}</h3><button data-vgprot>Protocolo</button></div>`;
  if (!L.length) return html + '<p class="small" style="margin:0 4px">Nada que vigilar este mes en los cultivos de tus fincas.</p>';
  if (arriba.length) html += `<div class="list compact">${arriba.map(fila).join('')}</div>`;
  if (resto.length) html += `<details class="vg-mas"${ui.vgMas ? ' open' : ''}><summary>Sigue activo (${resto.length})</summary><div class="list compact">${resto.map(fila).join('')}</div></details>`;
  return html;
}
function wireVigilancia(v) {
  const d = $('.vg-mas', v); if (d) d.ontoggle = () => { ui.vgMas = d.open; };
  $$('[data-vg]', v).forEach((b) => { b.onclick = () => abrirVigilancia(b.dataset.vg); });
  $$('[data-vgprot]', v).forEach((b) => { b.onclick = () => abrirProtocolo(); });
}
function abrirVigilancia(id) {
  openSheet('Vigilar', '', () => {
    const body = $('.sheet-body', sheetRoot);
    const x = VG.resumen(state, fincasEst(), hoy()).find((i) => i.r.id === id);
    if (!x) { body.innerHTML = '<p class="small">Este mes no toca.</p>'; return; }
    const r = x.r;
    body.innerHTML = `<h3 style="margin-top:0">${esc(r.plaga)}</h3><p class="small">${esc(VG.GRUPOS[r.grupo].nombre)} · de ${mesVG(r.ini)} a ${mesVG(r.fin)} · ${ETQ_VG[x.e]}</p>
      <div class="vg-dato"><span>Cómo vigilar</span>${esc(r.como || '—')}</div>
      <div class="vg-dato"><span>Umbral</span>${esc(r.umbral || '—')}</div>
      ${r.criterio ? `<div class="vg-dato"><span>Mi criterio</span>${esc(r.criterio)}</div>` : ''}
      <p class="hint" style="margin-top:8px">Fuente: ${esc(r.fuente)}</p>
      <div class="sec"><h3>Fincas (${x.fincas.length})</h3></div>
      <div class="list compact">${x.fincas.map((o, i) => `<button class="mini" data-vgf="${i}"><div><div class="name">${esc(o.f.nombre)}</div><div class="sub">${esc(o.c.nombre)}</div>${o.ant ? `<div class="sub neg">${esc(antTxt(o.ant))}</div>` : ''}</div><div class="side">Visitar ›</div></button>`).join('')}</div>
      <div class="actions"><button class="btn" id="vgEd">Corregir esta plaga</button></div>`;
    $$('[data-vgf]', body).forEach((b) => { b.onclick = () => { const o = x.fincas[+b.dataset.vgf]; reopen(() => abrirVisitaForm({ cli: o.c.id, fin: o.f.id })); }; });
    $('#vgEd', body).onclick = () => reopen(() => abrirRegla(id));
  });
  redrawSheet();
}

/* ----- En la visita ----- */
function vigVisita(c, finId) {
  const L = VG.deCultivo(state, c, fv.fecha || hoy());
  if (!L.length) return '';
  const h = fv.fecha || hoy();
  const items = L.map((x) => ({ ...x, ant: finId ? VG.antecedente(state, finId, x.r, h) : null })).sort((a, b) => (b.ant ? 1 : 0) - (a.ant ? 1 : 0) || (a.e === 'empieza' ? 0 : 1) - (b.e === 'empieza' ? 0 : 1));
  const nAnt = items.filter((x) => x.ant).length;
  return `<details class="vg-vis" data-vgd="${esc(c)}"${(fv.vg || {})[c] ? ' open' : ''}><summary>Vigilar en ${mesVG(Number(h.slice(5, 7)))} (${items.length})${nAnt ? ` · <b class="neg">${plural(nAnt, 'antecedente', 'antecedentes')}</b>` : ''}</summary>
    ${items.map((x) => `<div class="vg-item"><div class="cab"><b>${esc(x.r.plaga)}</b><button class="chip sm" data-vga="${esc(x.r.id)}" data-c="${esc(c)}">Anotar</button></div>
      ${x.ant ? `<div class="small neg">${esc(antTxt(x.ant))}</div>` : ''}
      <div class="small">${esc(x.r.como)}</div><div class="small"><b>Umbral:</b> ${esc(x.r.umbral || '—')}</div>${x.r.criterio ? `<div class="small"><b>Mi criterio:</b> ${esc(x.r.criterio)}</div>` : ''}</div>`).join('')}</details>`;
}
function wireVigVisita(body, toque) {
  $$('[data-vgd]', body).forEach((d) => { d.ontoggle = () => { fv.vg = fv.vg || {}; fv.vg[d.dataset.vgd] = d.open; }; });
  $$('[data-vga]', body).forEach((b) => {
    b.onclick = () => {
      const c = b.dataset.c, r = VG.protocolo(state).find((x) => x.id === b.dataset.vga);
      let p = state.plagas.find((x) => N(x.nombre) === N(VG.corto(r))) || state.plagas.find((x) => VG.coincide(r, x.nombre));
      const nombre = p ? p.nombre : AL.limpiar(VG.corto(r));
      if (!p) commit((s) => { AL.altaPlaga(s, nombre); }, { render: false });
      p = state.plagas.find((x) => N(x.nombre) === N(nombre));
      fv.sel[c].plagas[p.nombre] = fv.sel[c].plagas[p.nombre] || 'leve'; toque(); redrawSheet();
      toast(p.nombre + ' anotada como leve');
    };
  });
}

/* ----- Protocolo (editor) ----- */
function abrirProtocolo() {
  openSheet('Protocolo de vigilancia', '', () => {
    const body = $('.sheet-body', sheetRoot), L = VG.protocolo(state);
    body.innerHTML = `<div class="actions"><button class="btn primary" id="vgNueva">+ Añadir plaga</button></div>` + Object.entries(VG.GRUPOS).map(([k, g]) => `<div class="sec"><h3>${esc(g.nombre)}</h3></div><div class="list compact">${L.filter((r) => r.grupo === k).sort((a, b) => a.ini - b.ini).map((r) => `<button class="mini" data-vgr="${esc(r.id)}"><div><div class="name">${esc(r.plaga)}</div><div class="sub">${capVG(mesVG(r.ini))} a ${mesVG(r.fin)}${r.off ? ' · desactivada' : ''}${r.cambiada ? ' · cambiada por ti' : ''}</div></div><div class="side">›</div></button>`).join('')}</div>`).join('');
    $('#vgNueva', body).onclick = () => reopen(() => abrirRegla(null));
    $$('[data-vgr]', body).forEach((b) => { b.onclick = () => reopen(() => abrirRegla(b.dataset.vgr)); });
  });
  redrawSheet();
}
function abrirRegla(id) {
  const r = id ? VG.protocolo(state).find((x) => x.id === id) : { grupo: 'citricos', plaga: '', ini: HOYM().m + 1, fin: HOYM().m + 1, como: '', umbral: '', criterio: '', off: false };
  if (!r) return;
  const meses = (sel) => VG.MESES.map((n, i) => opt(i + 1, capVG(n), i + 1 === sel)).join('');
  openSheet(id ? r.plaga : 'Nueva plaga', `${id ? '' : `<label class="fld"><span>Cultivo</span><select id="vrG">${Object.entries(VG.GRUPOS).map(([k, g]) => opt(k, g.nombre, k === r.grupo)).join('')}</select></label><label class="fld"><span>Plaga o enfermedad</span><input type="text" id="vrP" autocomplete="off"></label>`}
    <div class="grid2"><label class="fld"><span>Empezar en</span><select id="vrI">${meses(r.ini)}</select></label><label class="fld"><span>Hasta</span><select id="vrF">${meses(r.fin)}</select></label></div>
    <label class="fld"><span>Cómo vigilar</span><textarea class="inp" id="vrC" rows="3">${esc(r.como)}</textarea></label>
    <label class="fld"><span>Umbral</span><textarea class="inp" id="vrU" rows="2">${esc(r.umbral)}</textarea></label>
    <label class="fld"><span>Mi criterio</span><textarea class="inp" id="vrM" rows="3" placeholder="La señal que me avisa antes">${esc(r.criterio || '')}</textarea></label>
    <label class="fld"><span>Estado</span><select id="vrO">${opt('0', 'Activa', !r.off)}${opt('1', 'Desactivada (no avisa)', !!r.off)}</select></label>
    <div class="actions"><button class="btn primary" id="vrS">Guardar</button></div>
    ${r.cambiada || r.propia ? `<div class="actions"><button class="btn" id="vrD">${r.propia ? 'Borrar esta plaga' : 'Volver al texto original'}</button></div>` : ''}`);
  const body = $('.sheet-body', sheetRoot);
  $('#vrS', body).onclick = () => {
    const nueva = id ? null : { grupo: $('#vrG', body).value, plaga: AL.limpiar($('#vrP', body).value) };
    if (nueva && !nueva.plaga) return toast('Escribe el nombre de la plaga', true);
    const x = { id: id || uid('vg'), ini: +$('#vrI', body).value, fin: +$('#vrF', body).value, como: $('#vrC', body).value.trim(), umbral: $('#vrU', body).value.trim(), criterio: $('#vrM', body).value.trim(), off: $('#vrO', body).value === '1' };
    if (nueva) Object.assign(x, nueva);
    else if (r.propia) Object.assign(x, { grupo: r.grupo, plaga: r.plaga });
    commit((s) => { const i = s.vigilancia.findIndex((v) => v.id === x.id); if (i < 0) s.vigilancia.push(x); else s.vigilancia[i] = x; });
    toast('Guardado'); reopen(abrirProtocolo);
  };
  const d = $('#vrD', body);
  if (d) d.onclick = () => {
    if (!window.confirm(r.propia ? '¿Borrar esta plaga del protocolo?' : '¿Perder tus cambios y volver al texto original?')) return;
    commit((s) => { s.vigilancia = s.vigilancia.filter((v) => v.id !== id); }); reopen(abrirProtocolo);
  };
}
