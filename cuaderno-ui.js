'use strict';
/* 2.7.0 · Cuaderno de campo de los clientes: casilla de quién lo lleva y «Por confirmar» en Sanidad › Tratamientos.
   Aquí solo se confirma lo aplicado. Corregir, eficacia, abonado, riego, cierre y PDF siguen en el panel «Cuadernos de campo».
   Todo pasa por la hoja «Cuadernos de clientes 2027» (acción «cuaderno» del script de Asesor). Usa las funciones de app.js. */
const CUI = (() => {
  const G = GAIA;
  let cu = CU.vacio(), corriendo = false, otra = false, f = null;
  const det = new Map(); // nº de registro → condiciones del Registro
  const cargar = async () => { try { const x = await dbGet('cuaderno'); if (x) cu = { ...cu, ...x }; } catch (_) { /* se vuelve a leer de la hoja */ } };
  /* Cambia y guarda en el aparato, de uno en uno (la respuesta de la hoja puede llegar mientras se confirma otro).
     Si no se puede guardar, no se da por hecho */
  let turno = Promise.resolve();
  function pon(fn) { const p = turno.then(async () => { const n = fn(cu); await dbSet('cuaderno', n); cu = n; }); turno = p.catch(() => {}); return p; }
  const listo = () => syncOn() && !!cu.datos;
  const propio = (c) => { const m = c.mid && IX && IX.cli.get(c.mid); return !!(m && MX.esPropio(m)); };

  /* ---------- Hoja ---------- */
  async function refrescar({ auto = false, manual = false } = {}) {
    if (!syncOn()) return;
    if (!navigator.onLine) { if (manual) toast('Sin conexión: se enviará al volver', true); return; }
    if (corriendo) { otra = true; return; }
    if (auto && !cu.cola.length && cu.lastPull && Date.now() - new Date(cu.lastPull).getTime() < 5 * 60000) return;
    corriendo = true;
    const ops = cu.cola, ch = cu.choques.length;
    try {
      const r = await callSync('cuaderno', { ops }, 90000);
      if (r.error === 'accion desconocida') { if (!cu.viejo) await pon((c) => ({ ...c, viejo: true })); if (manual) toast('Falta pegar el script nuevo de la hoja «Asesor»', true); return; }
      if (!r.ok || !r.datos) throw new Error(errSync(r, 'No se pudo leer la hoja de los cuadernos'));
      await pon((c) => ({ ...CU.recibir(c, r, new Set(ops.map((o) => o.id))), lastPull: new Date().toISOString() }));
      if (cu.choques.length > ch) toast('Un tratamiento ya estaba confirmado en otro sitio: míralo en Tratamientos', true); else if (manual) toast('Cuadernos al día');
    } catch (e) { await pon((c) => ({ ...c, lastError: e.message || String(e) })).catch(() => {}); if (manual) toast(cu.lastError, true); }
    finally {
      corriendo = false; globo(); if (['trat', 'clientes'].includes(ui.tab)) renderSoon();
      if (otra) { otra = false; if (cu.cola.length) refrescar(); }
    }
  }
  async function apunta(fn, msg) {
    try { await pon(fn); } catch (e) { toast('No se pudo guardar en este aparato: ' + (e.message || e), true); return false; }
    globo(); renderAll(); toast(msg + (navigator.onLine ? '' : ' · se enviará al volver la conexión')); refrescar(); return true;
  }
  const encola = (o, msg) => apunta((c) => ({ ...c, cola: [...c.cola, { id: uid('op'), ...o }] }), msg);

  /* ---------- Casilla: a quién le llevamos el cuaderno ---------- */
  const TXT_CLI = 'Le llevamos el cuaderno de campo';
  function casilla(c) {
    if (!syncOn() || propio(c)) return '';
    if (!c.mid) return '<p class="small" style="margin:0 2px 12px">Cuaderno de campo: enlaza antes al cliente con el maestro.</p>';
    if (!cu.datos) return cu.viejo ? '<p class="small" style="margin:0 2px 12px">Cuaderno de campo: falta pegar el script nuevo de la hoja «Asesor».</p>' : '';
    const on = CU.lleva(cu, c.mid);
    return `<button class="switch" data-cuad="${esc(c.id)}" role="switch" aria-checked="${on}">📒 ${TXT_CLI}<i></i></button>`;
  }
  async function cambia(id, desde) {
    const c = AL.cliente(state, id); if (!c || !c.mid) return;
    const on = !CU.lleva(cu, c.mid);
    await apunta((x) => CU.ponCliente(x, c.mid, c.nombre, on, desde, uid('op')), on ? 'Le llevamos el cuaderno' : 'Sin cuaderno: lo ya anotado se conserva');
  }
  function wireCasillas(body, alCambiar) { $$('[data-cuad]', body).forEach((b) => { b.onclick = async () => { b.disabled = true; await cambia(b.dataset.cuad, ($('#cuDesde', body) || {}).value); alCambiar(); }; }); }
  const etiqueta = (c) => (listo() && CU.lleva(cu, c.mid) ? '<span class="tag tag-cuad">cuaderno</span>' : '');
  function abrirClientes() {
    let desde = CU.DESDE;
    const draw = () => {
      const body = $('.sheet-body', sheetRoot), d = $('#cuDesde', body); if (d && d.value) desde = d.value;
      const L = [...AL.delAsesor(state), ...AL.soloPuntuales(state)].filter((c) => !propio(c) && (AL.activo(c, hoy()) || CU.lleva(cu, c.mid)));
      body.innerHTML = `<p class="small" style="margin-top:0">Marca a los clientes a los que les llevas el cuaderno. Es la misma lista que la del panel «Cuadernos de campo». Al desmarcar no se borra nada.</p>
        <label class="fld"><span>Al marcar uno nuevo, traer sus recetas desde</span><input type="date" id="cuDesde" value="${esc(desde)}"></label>
        ${L.map((c) => (c.mid ? `<button class="switch" data-cuad="${esc(c.id)}" role="switch" aria-checked="${CU.lleva(cu, c.mid)}">${esc(c.nombre)}<i></i></button>` : `<p class="small" style="margin:0 2px 12px">${esc(c.nombre)}: enlázalo antes con el maestro.</p>`)).join('')}`;
      wireCasillas(body, redrawSheet);
    };
    openSheet('Clientes con cuaderno', '', draw); draw();
  }

  /* ---------- Lista «Por confirmar» ---------- */
  const pend = () => (listo() ? CU.porConfirmar(state, cu) : []);
  function globo() { const b = $('#badgeSan'); if (!b) return; const n = pend().length + (syncOn() ? cu.choques.length : 0); b.textContent = n || ''; b.hidden = !n; }
  const cuando = (t) => { const d = AL.diffDias(hoy(), t.fecha); return d < 1 ? 'receta de hoy' : 'hace ' + plural(d, 'día', 'días'); };
  const prodsTxt = (t) => AL.ordenMezcla(t.prods).map((p) => p.nombre).join(', ');
  const CHOQUE = { cerrada: 'Esta receta ya se confirmó en el panel o en otro aparato.', descartada: 'Esta receta se descartó en el panel o en otro aparato.', repetido: 'Ya hay un tratamiento de esta receta con el mismo día, finca y cultivo.' };
  function seccion() {
    if (!syncOn()) return '';
    if (cu.viejo) return '<div class="aviso-anio"><div><b>Confirmar tratamientos: falta un paso</b><span>Hay que pegar el script nuevo de la hoja «Asesor». Mientras, confirma en el panel «Cuadernos de campo».</span></div></div>';
    if (!cu.datos) return `<p class="small" style="margin:0 2px 10px">${cu.lastError ? 'Cuadernos de campo: ' + esc(cu.lastError) : 'Leyendo los cuadernos de campo…'}</p>`;
    const L = pend(), cola = cu.cola.filter((o) => o.k === 'trat'), des = CU.descartadas(state, cu), n = [...CU.cuadernos(cu).values()].filter((x) => x.activo).length;
    const linea = (o) => `${esc(o.filas[0][CU.COL.cliente])} · ${esc(o.filas[0][CU.COL.finca])}`, sub = (o) => `${fF(o.filas[0][CU.COL.fecha])} · ${esc(o.filas.map((r) => r[CU.COL.producto]).join(', '))}`;
    return `<div class="cu-cab"><div class="day sem">Por confirmar en el cuaderno${L.length ? ` (${L.length})` : ''}</div><button class="chip sm" data-cu="clientes">Clientes (${n})</button></div>
      ${cu.lastError ? `<p class="hint warn" style="margin:0 2px 10px">Cuadernos: ${esc(cu.lastError)}</p>` : ''}
      ${cu.choques.map((o) => `<div class="cu-ch"><b>${linea(o)}</b><div class="small">${sub(o)}</div><p>${CHOQUE[o.conflicto] || CHOQUE.cerrada} El tuyo no se ha guardado.</p><div class="actions two"><button class="btn" data-cuquita="${esc(o.id)}">Quitar el mío</button><button class="btn" data-cufuerza="${esc(o.id)}">Guardar los dos</button></div></div>`).join('')}
      ${L.length ? `<div class="list">${L.map((t) => { const h = CU.hechos(cu, t.id), d = AL.diffDias(hoy(), t.fecha); return `<button class="row cu-row" data-cuconf="${esc(t.id)}"><div class="main"><div class="name">${esc(nomCli(t.cli) + ' · ' + (t.finNom || 'sin finca'))}</div><div class="sub">${esc([t.cultivo, t.problema].filter(Boolean).join(' · '))}</div><div class="sub">${esc(prodsTxt(t))}</div>${h.length ? `<div class="sub"><span class="pill in">Ya hecho</span>${h.map((x) => esc(x.finca) + ' ' + fF(x.fecha).slice(0, 5)).join(', ')}</div>` : ''}</div><div class="side small">${fF(t.fecha).slice(0, 5)}<div class="${d > 20 ? 'neg' : ''}">${cuando(t)}</div></div></button>`; }).join('')}</div>` : `<p class="small" style="margin:0 2px 10px">${n ? 'Nada por confirmar.' : 'Marca en «Clientes» a quién le llevas el cuaderno y saldrán aquí sus recetas.'}</p>`}
      ${cola.length ? `<details class="more" style="margin-top:8px"><summary>Confirmados sin enviar (${cola.length})</summary><div class="list compact">${cola.map((o) => `<div class="mini"><div><div class="name">${linea(o)}</div><div class="sub">${sub(o)}</div></div><button class="chip sm" data-cudesh="${esc(o.id)}">Deshacer</button></div>`).join('')}</div></details>` : ''}
      ${des.length ? `<details class="more" style="margin-top:8px"><summary>Descartadas (${des.length})</summary><div class="list compact">${des.map((t) => `<div class="mini"><div><div class="name">${esc(nomCli(t.cli) + ' · ' + (t.finNom || 'sin finca'))}</div><div class="sub">${fF(t.fecha)} · ${esc(prodsTxt(t))}</div></div><button class="chip sm" data-curec="${esc(t.id)}">Recuperar</button></div>`).join('')}</div></details>` : ''}
      <div class="day sem" style="margin-top:20px">Recetas</div>`;
  }
  const quita = (lista, id) => (c) => ({ ...c, [lista]: c[lista].filter((o) => o.id !== id) });
  function wire(v) {
    $$('[data-cu="clientes"]', v).forEach((b) => { b.onclick = abrirClientes; });
    $$('[data-cuconf]', v).forEach((b) => { b.onclick = () => abrir(b.dataset.cuconf); });
    $$('[data-curec]', v).forEach((b) => { b.onclick = () => { const t = state.trat.find((x) => x.id === b.dataset.curec), sin = cu.cola.find((o) => o.k === 'rec' && o.rid === t.id); if (sin && !corriendo) apunta(quita('cola', sin.id), 'Vuelve a «Por confirmar»'); else encola({ k: 'recuperar', rid: t.id, mid: CU.midDe(state, t) }, 'Vuelve a «Por confirmar»'); }; });
    $$('[data-cudesh]', v).forEach((b) => { armDelete(b, () => { if (corriendo) return toast('Se está enviando: espera un momento', true); apunta(quita('cola', b.dataset.cudesh), 'Confirmación deshecha'); }, 'Deshacer'); });
    $$('[data-cuquita]', v).forEach((b) => { armDelete(b, () => apunta(quita('choques', b.dataset.cuquita), 'Quitado: se queda el que ya estaba'), 'Quitar el mío'); });
    $$('[data-cufuerza]', v).forEach((b) => { armDelete(b, () => { const { conflicto, ...o } = cu.choques.find((x) => x.id === b.dataset.cufuerza); apunta((c) => ({ ...quita('choques', b.dataset.cufuerza)(c), cola: [...c.cola, { ...o, id: uid('op'), forzar: true }] }), 'Se guardan los dos'); }, 'Guardar los dos'); });
  }
  /* En el detalle de una receta */
  function bloque(t) {
    if (!listo() || !CU.lleva(cu, CU.midDe(state, t))) return '';
    const h = CU.hechos(cu, t.id), p = pend().some((x) => x.id === t.id);
    if (!h.length && !p) return '';
    return `<h3>Cuaderno de campo</h3>${h.map((x) => `<div class="box"><div><span>${esc(x.finca)}</span><b>${fF(x.fecha)}</b></div><div class="small">${nf(x.ha, 0, 2)} ha${x.caldo > 0 ? ' · ' + nf(x.caldo, 0, 0) + ' L de caldo' : ''}${x.sin ? ' · sin enviar' : ' · se corrige en el panel'}</div></div>`).join('')}${p ? '<div class="actions"><button class="btn primary" id="tdCu">Confirmar que se ha hecho</button></div>' : ''}`;
  }
  function wireBloque(body, t) { const b = $('#tdCu', body); if (b) b.onclick = () => reopen(() => abrir(t.id)); }

  /* ---------- Formulario: confirmar ---------- */
  const fmt = (n, d = 4) => (Number.isFinite(n) ? String(Math.round(n * 10 ** d) / 10 ** d).replace('.', ',') : '');
  function linea(p, mid) {
    const cat = state.productos.find((x) => N(x.nombre) === N(p.nombre)) || {}, h = CU.ficha(cu, mid, p.nombre), reg = p.reg || (cat.reg !== 'no' && cat.reg) || '';
    const o = { nombre: p.com || p.nombre, orig: p.com ? p.nombre : '', reg, ma: p.ma || cat.ma || '', uso: p.uso || '', mot: p.mot || '', fito: true, cant: '', man: false, ud: CU.unidadStock(AL.unidad(p.du)), d: parseNum(p.dv), du: AL.unidad(p.du), dv: AL.dosisTxt(p) };
    if (reg) return o;
    if (h) { if (h.nombre !== p.nombre) { o.orig = p.nombre; o.nombre = h.nombre; } return { ...o, reg: h.reg, ma: h.ma, fito: h.fito, av: h.reg ? 'El mismo que la última vez: comprueba que es el envase que ha usado.' : '' }; }
    o.fito = !(cat.reg === 'no' || ['fert', 'ph', 'ady'].includes(p.tipo));
    return o;
  }
  function fincas() { const c = AL.cliente(state, f.cli); return AL.uniq([...AL.fincasDe(state, IX, c.id).map((x) => x.nombre), ...CU.fincasParc(cu, f.mid)]); }
  const fichaFin = () => AL.fincasDe(state, IX, f.cli).find((x) => N(x.nombre) === N(f.finca));
  function ponSitio() {
    const m = fichaFin(), s = CU.sitio(cu, f.mid, f.finca, f.cultivo, m && m.ha);
    f.ha = fmt(s.ha); f.recintos = s.recintos; f.de = s.de; if (!f.cultivo && s.cultivo) f.cultivo = NOM.oficial('cultivo', s.cultivo);
  }
  function abrir(rid) {
    const t = state.trat.find((x) => x.id === rid); if (!t) return;
    const mid = CU.midDe(state, t), ap = CU.personas(cu, mid, 'Aplicador'), eq = CU.personas(cu, mid, 'Equipo'), pl = /\d+/.exec(t.plazo || '');
    f = { rid, cli: t.cli, mid, cliente: nomCli(t.cli), rec: t, fecha: '', finca: t.finNom || '', cultivo: NOM.oficial('cultivo', t.cultivo || ''), prob: NOM.oficial('plaga', t.problema || '', t.cultivo || ''), tipo: 'Fitosanitario', ha: '', caldo: '', recintos: '', plazo: pl ? pl[0] : String(t.plazo || ''), aplic: ap.ultimo, equipo: eq.ultimo, aps: ap.lista, eqs: eq.lista, obs: '', queda: !t.finNom || N(t.finNom) === 'todas', prods: AL.ordenMezcla(t.prods).map((p) => linea(p, mid)) };
    if (N(f.finca) === 'todas') f.finca = '';
    if (f.finca && CU.hechos(cu, rid).some((x) => N(x.finca) === N(f.finca))) f.finca = '';
    if (f.finca) ponSitio();
    const body = openSheet('Confirmar tratamiento', '', dibujar);
    delegar(body); dibujar();
    RG.asegurar().then(() => { if (f && f.rid === rid && sheetOpen) { usos(); pintar(); } });
  }
  /* Con un solo uso autorizado posible no hay nada que elegir */
  function usos() { if (G.listo()) for (const p of f.prods) { const g = p.fito && G.producto(p.reg); if (g) p.ma = G.completaMa(p.ma, p.reg); if (g && !p.uso) { const l = G.usosPara(g, NOM.corto('cultivo', f.cultivo)).si; if (l.length === 1) p.uso = l[0].clave; } } }
  function calcular() { const c = parseNum(f.caldo); for (const p of f.prods) if (!p.man) p.cant = fmt(CU.cantidad(c, p.d, p.du)); }
  function revisa(p) {
    if (!p.fito || !p.reg.trim() || !G.listo()) return null;
    const g = G.producto(p.reg); if (!g) return [{ k: 'mal', t: `El nº ${p.reg} no está en el Registro descargado (${G.f2(G.meta().fecha)}). Míralo en la etiqueta.` }];
    if (!det.has(g.reg)) return undefined;
    return G.revisar({ p: g, uso: p.uso, det: det.get(g.reg), cultivo: NOM.corto('cultivo', f.cultivo), ha: parseNum(f.ha), caldo: parseNum(f.caldo), cant: parseNum(p.cant), ud: p.ud, fecha: f.fecha, hoy: hoy(), plazo: f.plazo, nota: G.notaDe(g, p.nombre), previos: CU.previos(cu, f.mid, f.finca, f.cultivo) });
  }
  const resumen = (rs) => { const m = rs.filter((r) => r.k === 'mal'), v = rs.filter((r) => r.k === 'mira'); return `${m.length ? 'No cuadra: ' + m.map((r) => r.t).join(' ') : v.length ? 'Mirar: ' + v.map((r) => r.t).join(' ') : 'Cuadra con el Registro.'} [Registro ${G.f2(G.meta().fecha)}]`.slice(0, 1500); };
  const IC = { ok: '✓', mal: '✕', mira: '!' };
  function nombre(tp) {
    const v = tp === 'cultivo' ? f.cultivo : f.prob, du = NOM.dudas(tp, v, f.cultivo); if (!v.trim()) return '';
    if (!du.length) { const e = NOM.eppos(tp, v, f.cultivo), o = NOM.oficial(tp, v, f.cultivo); return `<p class="hint">${N(o) === N(v) ? 'Nombre oficial' : 'Se guarda como: ' + esc(o)}${e ? ' · EPPO ' + esc(e) : ''}</p>`; }
    const xs = NOM.buscar(tp, du[0], { cultivo: f.cultivo, max: 5 });
    return `<p class="hint warn">«${esc(du[0])}» no está en la lista oficial.${xs.length ? ' Elige:' : ' Escríbelo de otra forma o complétalo luego en el panel.'}</p>${xs.length ? `<div class="chips wrap" style="margin:-6px 0 14px">${xs.map((e) => `<button type="button" class="chip sm" data-cn="${tp}" data-de="${esc(du[0])}" data-a="${esc(e.nombre)}">${esc(e.corto)}</button>`).join('')}</div>` : ''}`;
  }
  function info() {
    const c = parseNum(f.caldo), h = parseNum(f.ha), t = [];
    if (f.de) t.push('Superficie de ' + f.de + '.'); if (c > 0 && h > 0) t.push(nf(c / h, 0, 0) + ' L/ha de caldo.');
    return t.join(' ');
  }
  function lineaHTML(p, i) {
    return `<div class="prod" data-i="${i}"><div class="cu-pt"><b>${esc(p.nombre)}</b><span class="small">${p.dv ? esc(p.dv) + '/1000 L' : ''}</span>${f.prods.length > 1 ? `<button type="button" class="quitar" data-cq="${i}" aria-label="No se echó: quitar ${esc(p.nombre)}">×</button>` : ''}</div>
      ${p.orig ? `<div class="small">En la receta: ${esc(p.orig)}</div>` : ''}
      <div class="grid2" style="margin-top:8px"><label class="fld"><span>Cantidad total</span><input type="text" inputmode="decimal" autocomplete="off" data-c="cant" value="${esc(p.cant)}"></label><label class="fld"><span>Unidad</span><select data-c="ud">${['L', 'kg'].map((u) => opt(u, u, u === p.ud)).join('')}</select></label></div>
      <div data-cr="${i}"></div>
      <label class="fld" data-cm="${i}" hidden><span>No cuadra con el Registro: motivo</span><input type="text" autocomplete="off" data-c="mot" value="${esc(p.mot)}" placeholder="Por qué se hizo así"></label>
      <details class="cu-det" ${p.ab || (p.fito && !p.reg) ? 'open' : ''}><summary>${p.fito && !p.reg ? 'Falta el nº de registro' : 'Usó otra marca u otro envase'}</summary><div class="grid2" style="margin-top:8px"><label class="fld"><span>Nombre comercial</span><input type="text" autocomplete="off" data-c="nombre" value="${esc(p.nombre)}"></label><label class="fld"><span>Nº de registro</span><input type="text" autocomplete="off" data-c="reg" value="${esc(p.reg)}" ${p.fito ? '' : 'disabled'}></label></div>
      <label class="cu-ck"><input type="checkbox" data-c="nofito" ${p.fito ? '' : 'checked'}> No es fitosanitario (pH, foliar, mojante)</label></details></div>`;
  }
  function dibujar() {
    const body = $('.sheet-body', sheetRoot); if (!body || !f) return;
    const h = CU.hechos(cu, f.rid), fs = fincas(), fija = !f.finca || fs.some((x) => N(x) === N(f.finca)), hayMas = f.prob === '' || f.cultivo === '' || NOM.dudas('plaga', f.prob, f.cultivo).length || NOM.dudas('cultivo', f.cultivo).length || !f.aplic || !f.equipo;
    body.innerHTML = `<div class="box"><b>${esc(f.cliente)}</b><div class="small">Receta del ${fF(f.rec.fecha)}${f.rec.finNom ? ' · ' + esc(f.rec.finNom) : ''} · ${esc([f.rec.cultivo, f.rec.problema].filter(Boolean).join(' · '))}</div>${h.length ? `<div class="small">Ya confirmado en: ${h.map((x) => esc(x.finca) + ' (' + fF(x.fecha).slice(0, 5) + ')').join(', ')}</div>` : ''}</div>
      <label class="fld"><span>Fecha en que se hizo</span><input type="date" data-f="fecha" max="${hoy()}" value="${esc(f.fecha)}"></label>
      <div class="quick">${[['Hoy', hoy()], ['Ayer', AL.sumarDias(hoy(), -1)]].map(([t, d]) => `<button type="button" class="chip" data-cd="${d}" aria-pressed="${f.fecha === d}">${t}</button>`).join('')}</div>
      <label class="fld"><span>Finca</span><select data-f="fincaS"><option value="">Elige…</option>${fs.map((x) => opt(x, x, N(x) === N(f.finca) && !f.otra)).join('')}${opt('__otra', 'Otra (escribir)…', !!f.otra || !fija)}</select></label>
      ${f.otra || !fija ? `<label class="fld"><span>Nombre de la finca</span><input type="text" autocomplete="off" data-f="finca" value="${esc(f.finca)}"></label>` : ''}
      <div class="grid2"><label class="fld"><span>Superficie (ha)</span><input type="text" inputmode="decimal" autocomplete="off" data-f="ha" value="${esc(f.ha)}"></label><label class="fld"><span>Caldo total (L)</span><input type="text" inputmode="decimal" autocomplete="off" data-f="caldo" value="${esc(f.caldo)}"></label></div>
      <p class="hint" id="cuInfo">${info()}</p>
      <h3>Productos</h3><div id="cuProds">${f.prods.map(lineaHTML).join('')}</div>
      <details class="more" id="cuMas" ${f.mas || hayMas ? 'open' : ''}><summary>Cultivo, plaga, aplicador y equipo</summary>
        <label class="fld" style="margin-top:8px"><span>Cultivo</span><input type="text" autocomplete="off" data-f="cultivo" value="${esc(f.cultivo)}"></label><div id="cuNc">${nombre('cultivo')}</div>
        <label class="fld"><span>Tipo</span><select data-f="tipo">${['Fitosanitario', 'Herbicida'].map((x) => opt(x, x, x === f.tipo)).join('')}</select></label>
        <label class="fld"><span>Plaga, enfermedad o hierba</span><input type="text" autocomplete="off" data-f="prob" value="${esc(f.prob)}"></label><div id="cuNp">${nombre('plaga')}</div>
        <div class="grid2"><label class="fld"><span>Aplicador</span><input type="text" autocomplete="off" list="cuAp" data-f="aplic" value="${esc(f.aplic)}"></label><label class="fld"><span>Equipo</span><input type="text" autocomplete="off" list="cuEq" data-f="equipo" value="${esc(f.equipo)}"></label></div>
        <datalist id="cuAp">${f.aps.map((x) => `<option value="${esc(x)}">`).join('')}</datalist><datalist id="cuEq">${f.eqs.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <label class="fld"><span>Recintos SIGPAC</span><input type="text" autocomplete="off" data-f="recintos" value="${esc(f.recintos)}"></label>
        <label class="fld"><span>Plazo de seguridad (días)</span><input type="text" autocomplete="off" data-f="plazo" value="${esc(f.plazo)}"></label>
        <label class="fld"><span>Observaciones</span><input type="text" autocomplete="off" data-f="obs" value="${esc(f.obs)}"></label></details>
      <label class="cu-ck" style="margin:14px 2px"><input type="checkbox" data-f="queda" ${f.queda ? 'checked' : ''}> Queda otra finca u otro día por hacer con esta receta</label>
      <p class="hint warn" id="cuErr" role="alert"></p>
      <div class="actions"><button class="btn primary" id="cuOk">Confirmar tratamiento</button><button class="btn danger" id="cuNo">${h.length ? 'No quedan más fincas: cerrar receta' : 'No se hizo: descartar'}</button></div>
      <p class="small" style="margin-top:10px">La eficacia se pone a los 10 días en el panel «Cuadernos de campo». Allí también se corrige lo confirmado.</p>`;
    $('#cuOk', body).onclick = guardar;
    armDelete($('#cuNo', body), async () => { const o = { k: 'rec', rid: f.rid, mid: f.mid, est: h.length ? 'ok' : 'no' }; if (await encola(o, h.length ? 'Receta cerrada' : 'Receta descartada')) { f = null; closeSheet(); } }, h.length ? 'No quedan más fincas: cerrar receta' : 'No se hizo: descartar');
    pintar();
  }
  /* Repinta solo la revisión y los textos: no toca lo que se está escribiendo */
  function pintar() {
    const body = $('.sheet-body', sheetRoot); if (!body || !f || !$('#cuProds', body)) return;
    $('#cuInfo', body).textContent = info();
    f.prods.forEach((p, i) => {
      const z = $(`[data-cr="${i}"]`, body), g = p.fito && G.listo() && G.producto(p.reg); if (!z) return;
      if (g && !det.has(g.reg)) { G.detalle(g).then((d) => det.set(g.reg, d), () => det.set(g.reg, null)).then(pintar); }
      const rs = revisa(p); let h = '';
      if (p.fito && p.reg && !G.listo()) h = '<div class="small">Sin revisar: el Registro aún no está descargado en este aparato.</div>';
      else if (rs === undefined) h = '<div class="small">Revisando…</div>';
      else if (rs) {
        const us = g ? G.usosPara(g, NOM.corto('cultivo', f.cultivo)) : null, todos = us ? [...us.si, ...(p.uso ? us.no.filter((u) => u.clave === p.uso) : [])] : [];
        h = `<div class="small">${esc(p.reg)}${p.ma ? ' · ' + esc(p.ma) : ''}</div>${p.av ? `<div class="small">${esc(p.av)}</div>` : ''}${todos.length ? `<select data-cu-uso="${i}" aria-label="Uso autorizado"><option value="">Uso autorizado: elige…</option>${todos.map((u) => opt(u.clave, u.clave, u.clave === p.uso)).join('')}</select>` : ''}<ul class="rgr">${rs.filter((r) => r.k !== 'ok').map((r) => `<li class="${r.k}"><i>${IC[r.k]}</i><span>${esc(r.t)}</span></li>`).join('') || '<li class="ok"><i>✓</i><span>Cuadra con el Registro.</span></li>'}</ul>`;
      }
      if (z._h !== h) { z._h = h; z.innerHTML = h; }
      $(`[data-cm="${i}"]`, body).hidden = !(rs && rs.some((r) => r.k === 'mal'));
    });
  }
  function delegar(body) {
    const cants = () => f.prods.forEach((p, i) => { const e = $(`[data-i="${i}"] [data-c="cant"]`, body); if (e && !p.man) e.value = p.cant; });
    const val = (k) => { const e = $(`[data-f="${k}"]`, body); if (e) e.value = f[k]; };
    const nombres = () => { $('#cuNc', body).innerHTML = nombre('cultivo'); $('#cuNp', body).innerHTML = nombre('plaga'); };
    body.oninput = (e) => {
      if (!f) return; const t = e.target, i = t.closest('[data-i]'), k = t.dataset.f, c = t.dataset.c; const er = $('#cuErr', body); if (er) er.textContent = '';
      if (i && c) {
        const p = f.prods[+i.dataset.i];
        if (c === 'nofito') { p.fito = !t.checked; p.ab = true; $('[data-c="reg"]', i).disabled = !p.fito; } else p[c] = t.value;
        if (c === 'cant') p.man = t.value.trim() !== '';
        if (c === 'reg') { const g = G.listo() && G.producto(p.reg); p.ma = g ? G.conMateria(g) : ''; p.uso = ''; p.av = ''; usos(); }
        if (c === 'nombre' && !p.orig) p.orig = f.rec.prods.some((x) => N(x.nombre) === N(p.nombre)) ? '' : (AL.ordenMezcla(f.rec.prods)[+i.dataset.i] || {}).nombre || '';
        return pintar();
      }
      if (!k || k === 'fincaS') return;
      f[k] = t.type === 'checkbox' ? t.checked : t.value;
      if (k === 'caldo') { calcular(); cants(); }
      if (k === 'ha' || k === 'recintos') f.de = '';
      if (k === 'fecha') $$('[data-cd]', body).forEach((b) => b.setAttribute('aria-pressed', b.dataset.cd === f.fecha));
      pintar();
    };
    body.onchange = (e) => {
      if (!f) return; const t = e.target, k = t.dataset.f;
      if (t.dataset.cuUso != null) { f.prods[+t.dataset.cuUso].uso = t.value; t.blur(); return pintar(); }
      if (k === 'fincaS') { f.mas = $('#cuMas', body).open; f.otra = t.value === '__otra'; f.finca = f.otra ? '' : t.value; f.ha = ''; f.recintos = ''; f.de = ''; if (f.finca) ponSitio(); return redrawSheet(); }
      if (k === 'finca' || k === 'cultivo') { if (k === 'cultivo') { for (const p of f.prods) if (p.fito && p.reg && G.listo()) { const g = G.producto(p.reg); if (g && p.uso && !G.usosPara(g, NOM.corto('cultivo', f.cultivo)).si.some((u) => u.clave === p.uso)) p.uso = ''; } usos(); nombres(); } if (f.finca && (f.de || !f.ha)) { ponSitio(); val('ha'); val('recintos'); } return pintar(); }
      if (k === 'prob') nombres();
    };
    body.onclick = (e) => {
      if (!f) return; const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.cd) { f.fecha = b.dataset.cd; val('fecha'); $$('[data-cd]', body).forEach((x) => x.setAttribute('aria-pressed', x === b)); pintar(); }
      else if (b.dataset.cq != null) { f.prods.splice(+b.dataset.cq, 1); f.mas = $('#cuMas', body).open; redrawSheet(); }
      else if (b.dataset.cn) { const k = b.dataset.cn === 'cultivo' ? 'cultivo' : 'prob'; f[k] = NOM.separar(b.dataset.cn, f[k], f.cultivo).map((x) => (x.txt === b.dataset.de ? b.dataset.a : x.e ? x.e.nombre : x.txt)).join('; '); val(k); if (k === 'cultivo') usos(); nombres(); pintar(); }
    };
  }
  let guardando = false;
  async function guardar() {
    const body = $('.sheet-body', sheetRoot); if (guardando || !f) return;
    const mal = (t, sel) => { $('#cuErr', body).textContent = t; const e = sel && $(sel, body); if (e) { const d = e.closest('details'); if (d) d.open = true; e.focus(); e.scrollIntoView({ block: 'center' }); } toast(t, true); };
    const ha = parseNum(f.ha), caldo = parseNum(f.caldo);
    if (!f.fecha) return mal('Pon la fecha en que se hizo', '[data-f="fecha"]');
    if (f.fecha > hoy()) return mal('La fecha no puede ser posterior a hoy', '[data-f="fecha"]');
    if (!f.finca.trim()) return mal('Pon la finca', f.otra ? '[data-f="finca"]' : '[data-f="fincaS"]');
    if (!(ha > 0)) return mal('Pon la superficie tratada en hectáreas', '[data-f="ha"]');
    if (f.caldo.trim() && !(caldo > 0)) return mal('El caldo no es un número válido', '[data-f="caldo"]');
    if (!f.cultivo.trim()) return mal('Pon el cultivo', '[data-f="cultivo"]');
    for (const [i, p] of f.prods.entries()) { if (!p.nombre.trim()) return mal('Pon el nombre del producto', `[data-i="${i}"] [data-c="nombre"]`); if (!(parseNum(p.cant) > 0)) return mal('Pon la cantidad de ' + p.nombre + ' (o el caldo total)', `[data-i="${i}"] [data-c="cant"]`); }
    const rep = CU.tratamientos(cu).find((t) => t.mid === f.mid && t.fecha === f.fecha && N(t.finca) === N(f.finca) && NOM.mismo('cultivo', t.cultivo, f.cultivo) && t.prods.some((p) => f.prods.some((q) => N(p.nombre) === N(q.nombre))));
    if (rep) return mal('Ya hay un tratamiento con ese producto ese día en ' + f.finca, '[data-f="fecha"]');
    guardando = true; $('#cuOk', body).disabled = true;
    try {
      for (const p of f.prods) { const g = p.fito && G.listo() && G.producto(p.reg); if (g && !det.get(g.reg)) det.set(g.reg, await G.detalle(g).catch(() => null)); }
      if (!f) return;
      for (const [i, p] of f.prods.entries()) {
        if (!p.fito) continue;
        const rs = revisa(p); if (!rs) { p.rev = G.listo() ? 'Sin comprobar: falta el nº de registro.' : 'Sin comprobar: no se pudo leer el Registro.'; p.mot = ''; continue; }
        p.rev = resumen(rs);
        if (!rs.some((r) => r.k === 'mal')) p.mot = ''; else if (!p.mot.trim()) { pintar(); return mal(p.nombre + ' no cuadra con el Registro: corrígelo o escribe el motivo', `[data-i="${i}"] [data-c="mot"]`); }
      }
      const m = fichaFin(), tid = 'tc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const x = { ...f, ha, caldo, finca: f.finca.trim(), fid: (m && m.mid) || '', cultivo: NOM.oficial('cultivo', f.cultivo.trim()), prob: NOM.oficial('plaga', f.prob.trim(), f.cultivo), recintos: f.recintos.trim(), aplic: f.aplic.trim(), equipo: f.equipo.trim(), plazo: f.plazo.trim(), obs: f.obs.trim(), prods: f.prods.map((p) => ({ ...p, nombre: p.nombre.trim(), reg: p.reg.trim(), mot: p.mot.trim(), cant: parseNum(p.cant) })) };
      if (await encola({ k: 'trat', tid, rid: f.rid, mid: f.mid, filas: CU.filas(x, tid, hoy()), cerrar: !f.queda }, 'Tratamiento confirmado')) { f = null; closeSheet(); }
    } finally { guardando = false; const b = $('#cuOk'); if (b) b.disabled = false; }
  }
  return { cargar, refrescar, casilla, wireCasillas, etiqueta, seccion, wire, bloque, wireBloque, globo, pend, listo, estado: () => cu };
})();
