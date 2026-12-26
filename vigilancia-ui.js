'use strict';
/* Pantallas de la vigilancia: Resumen, visita y editor del protocolo. Usa las funciones de app.js. */
const mesVG = (n) => VG.MESES[n - 1];
const capVG = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ETQ_VG = { empieza: 'empieza', activo: 'sigue', prepara: 'prepara' };
const antTxt = (a) => 'Ya salió el ' + fF(a.fecha) + ' (' + a.nombre + ', ' + a.nivel + ')';

/* ----- Pestaña Sanidad › Plagas (2.2.0) ----- */
const SAN = [['plagas', 'Plagas'], ['trat', 'Tratamientos'], ['tiempo', 'Tiempo'], ['gaia', 'GAIA']];
const segSanidad = () => `<div class="seg san">${SAN.map(([k, t]) => `<button data-sseg="${k}" aria-pressed="${ui.tab === k}">${t}</button>`).join('')}</div>`;
const LETRAS_VG = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
/* Fincas y reglas según el cultivo elegido */
function datosPlagas() {
  const fe0 = fincasEst();
  if (ui.cultP && !AL.cultivosDe(fe0).some((c) => N(c.nombre) === N(ui.cultP))) ui.cultP = '';
  const c = ui.cultP;
  const fe = c ? fe0.filter((x) => AL.tieneCultivo(x.f, c)) : fe0;
  const vale = (r) => !c || VG.aplica(r, c);
  return { fe0, fe, c, vale, L: VG.resumen(state, fe, hoy()).filter((x) => vale(x.r)) };
}
function headPlagas() {
  const L = VG.resumen(state, fincasEst(), hoy()), m = HOYM().m + 1;
  const conAnt = new Set(); L.forEach((x) => x.fincas.forEach((o) => { if (o.ant) conAnt.add(o.f.id); }));
  return `<div class="kpis three">${kpi('Empiezan en ' + mesVG(m), L.filter((x) => x.e === 'empieza').length, L.some((x) => x.e === 'empieza') ? 'warn' : '')}${kpi('Activas', L.filter((x) => x.e !== 'prepara').length)}${kpi('Fincas con antecedente', conAnt.size, conAnt.size ? 'warn' : '')}</div>`;
}
function viewPlagas() {
  const d = datosPlagas(), m = HOYM().m + 1, sig = (m % 12) + 1;
  let html = `<div class="chips">${[['activas', 'Activas este mes'], ['protocolo', 'Protocolo'], ['calendario', 'Calendario']].map(([k, t]) => `<button class="chip sm" data-pvista="${k}" aria-pressed="${ui.pVista === k}">${t}</button>`).join('')}</div>` + chipsCultivo(d.fe0, d.c, 'data-cultp');
  const fila = (x) => `<button class="mini" data-vg="${esc(x.r.id)}"><div><div class="name">${esc(x.r.plaga)}</div><div class="sub">${esc(VG.GRUPOS[x.r.grupo].nombre + ' · ' + plural(x.fincas.length, 'finca', 'fincas'))}${x.nAnt ? ` · <b class="neg">${plural(x.nAnt, 'con antecedente', 'con antecedentes')}</b>` : ''}</div></div><span class="vg-tag ${x.e}">${ETQ_VG[x.e]}</span></button>`;
  if (ui.pVista === 'activas') {
    if (!d.L.length) return html + '<div class="empty">Nada que vigilar este mes' + (d.c ? ' en ' + esc(d.c.toLowerCase()) : ' en los cultivos de tus fincas') + '.</div>';
    for (const [e, t] of [['empieza', 'Empiezan en ' + mesVG(m)], ['activo', 'Siguen activas'], ['prepara', 'Preparar para ' + mesVG(sig)]]) {
      const G = d.L.filter((x) => x.e === e);
      if (G.length) html += `<div class="sec"><h3>${esc(t)} (${G.length})</h3></div><div class="list compact">${G.map(fila).join('')}</div>`;
    }
    return html;
  }
  const P = VG.protocolo(state).filter(d.vale);
  const grupos = Object.entries(VG.GRUPOS).map(([k, g]) => [g, P.filter((r) => r.grupo === k).sort((a, b) => ((a.ini - m + 12) % 12) - ((b.ini - m + 12) % 12) || a.plaga.localeCompare(b.plaga, 'es'))]).filter(([, L]) => L.length);
  if (!grupos.length) return html + '<div class="empty">No hay plagas en el protocolo para este cultivo.</div>';
  if (ui.pVista === 'protocolo') {
    html += '<div class="actions"><button class="btn" data-vgnueva>+ Añadir plaga</button></div>';
    for (const [g, L] of grupos) html += `<div class="sec"><h3>${esc(g.nombre)}</h3></div><div class="list compact">${L.map((r) => `<button class="mini vg-prot${r.off ? ' dim' : ''}" data-vgr="${esc(r.id)}"><div><div class="name">${esc(r.plaga)}</div>
      <div class="sub">${capVG(mesVG(r.ini))} a ${mesVG(r.fin)}${r.off ? ' · desactivada' : ''}${r.cambiada ? ' · cambiada por ti' : ''}</div>
      <div class="sub"><b>Cómo:</b> ${esc(r.como || '—')}</div><div class="sub"><b>Umbral:</b> ${esc(r.umbral || '—')}</div>${r.criterio ? `<div class="sub"><b>Mi criterio:</b> ${esc(r.criterio)}</div>` : ''}<div class="sub small">${esc(r.fuente || '')}</div></div><div class="side">›</div></button>`).join('')}</div>`;
    return html;
  }
  const cab = `<div class="vg-cal cab"><span></span>${LETRAS_VG.map((l, i) => `<i class="${i + 1 === m ? 'hoy' : ''}">${l}</i>`).join('')}</div>`;
  for (const [g, L] of grupos) html += `<div class="sec"><h3>${esc(g.nombre)}</h3></div><div class="vg-cals">${cab}${L.map((r) => `<button class="vg-cal${r.off ? ' dim' : ''}" data-vgr="${esc(r.id)}"><span>${esc(r.plaga)}</span>${LETRAS_VG.map((_, i) => { const mm = i + 1, on = !r.off && VG.estado({ ...r, off: false }, mm) && VG.estado({ ...r, off: false }, mm) !== 'prepara'; return `<i class="${on ? (mm === r.ini ? 'on ini' : 'on') : ''}${mm === m ? ' hoy' : ''}"></i>`; }).join('')}</button>`).join('')}</div>`;
  return html + '<p class="small" style="margin:8px 4px">Más oscuro: mes en que empieza. Toca una plaga para corregirla.</p>';
}
function wirePlagas(v) {
  $$('[data-sseg]', v).forEach((b) => { b.onclick = () => { ui.tab = b.dataset.sseg; renderAll(); if (ui.tab === 'tiempo' && !tiempoAlDia()) cargarTiempo(); }; });
  $$('[data-pvista]', v).forEach((b) => { b.onclick = () => { ui.pVista = b.dataset.pvista; renderAll(); }; });
  $$('[data-cultp]', v).forEach((b) => { b.onclick = () => { ui.cultP = b.dataset.cultp; renderAll(); }; });
  $$('[data-vg]', v).forEach((b) => { b.onclick = () => abrirVigilancia(b.dataset.vg); });
  $$('[data-vgr]', v).forEach((b) => { b.onclick = () => abrirRegla(b.dataset.vgr); });
  $$('[data-vgnueva]', v).forEach((b) => { b.onclick = () => abrirRegla(null); });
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

/* ----- Editor de una plaga del protocolo ----- */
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
    toast('Guardado'); closeSheet();
  };
  const d = $('#vrD', body);
  if (d) d.onclick = () => {
    if (!window.confirm(r.propia ? '¿Borrar esta plaga del protocolo?' : '¿Perder tus cambios y volver al texto original?')) return;
    commit((s) => { s.vigilancia = s.vigilancia.filter((v) => v.id !== id); }); closeSheet();
  };
}
