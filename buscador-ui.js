'use strict';
/* 2.6.0 · Sanidad › GAIA: buscador del Registro de Productos Fitosanitarios (MAPA) dentro de Asesor.
   Usa los datos que ya guarda registro-ui.js en el aparato (gaia/), así que funciona sin conexión.
   No recomienda: enseña lo que dice el Registro. Todo texto del Registro entra con esc(). Usa las funciones de app.js. */
const BG = (() => {
  const G = GAIA, POR = 25;
  const S = { q: '', cultivo: null, plaga: null, canc: false, grupo: false }; // se conserva mientras la app está abierta
  let D = null, campos = null, lim = POR, estado = 'nada', tm = 0;
  const num = (n) => Number(n).toLocaleString('es-ES', { maximumFractionDigits: 10 });
  const sq = G.sq, f = G.f2, trim = (s) => String(s ?? '').trim();
  const vacio = '<i class="ga-vac">vacío en el Registro</i>';
  const dato = (v) => (trim(v) === '' ? vacio : esc(v));

  /* ---------- Datos ---------- */
  function prepara() {
    if (campos || !G.listo()) return !!campos;
    D = G.datos();
    campos = D.P.map((p) => [['reg', p.reg], ['nombre', p.nombre],
      ...p.denominaciones_comunes.map((d) => ['Denominación común (listado del MAPA)', d[0]]),
      ...p.otras_denominaciones.map((d) => ['Otra denominación en el Registro', d]),
      ...p.otros_nombres.map((d) => ['Otro nombre en el Registro', d]),
      ...p.sustancias.flatMap((s) => [['sust', s[0]], ['sust', s[1]]])].filter((x) => x[1]).map(([k, v]) => ({ k, v, s: sq(v) })));
    return true;
  }
  function pedir() {
    if (prepara()) { estado = 'ok'; return; }
    if (estado !== 'nada') return; // tras un fallo espera a «Reintentar»
    estado = 'cargando';
    RG.asegurar().then((si) => { estado = si && prepara() ? 'ok' : 'fallo'; if (ui.tab === 'gaia') renderAll(); });
  }

  /* ---------- Búsqueda (la misma del artefacto GAIA) ---------- */
  const raizC = (c) => { c = c.trim(); while (c.endsWith('00') && c.length > 2) c = c.slice(0, -2); return c; };
  const raiz = (k, c) => (k === 'cultivo' ? raizC(c) : c.trim());
  const sobre = (k, a, b) => { a = raiz(k, a); b = raiz(k, b); return k === 'cultivo' ? a !== b && b.startsWith(a) : b.startsWith(a + '.'); };
  const tabla = (k) => (k === 'cultivo' ? D.U.cultivos : D.U.plagas);
  function conjunto(k) {
    const s = S[k]; if (!s) return null;
    const T = tabla(k), ex = new Set(), gr = new Set(), t = s.cod == null ? sq(s.txt) : '';
    T.forEach((x, i) => { if (s.cod != null ? x[0] === s.cod : t && sq(x[1]).includes(t)) ex.add(i); });
    T.forEach((x, i) => { if (!ex.has(i) && [...ex].some((j) => sobre(k, x[0], T[j][0]))) gr.add(i); });
    return { ex, gr };
  }
  function usosDe(i, C, A, grupo) {
    if (!C && !A) return null;
    const r = [];
    D.U.usos[i].forEach((u, n) => {
      const c = !C || C.ex.has(u[0]), a = !A || A.ex.has(u[1]);
      if (c && a) r.push({ n, g: false });
      else if (grupo && (c || C.gr.has(u[0])) && (a || A.gr.has(u[1]))) r.push({ n, g: true });
    });
    return r;
  }
  function casa(i, q, toks) {
    let b = null;
    for (const c of campos[i]) { const n = c.s === q ? 0 : c.s.startsWith(q) ? 1 : c.s.includes(q) ? 2 : 9; if (n < 9 && (!b || n < b.n)) b = { n, f: c }; }
    if (b) return b;
    if (toks.length > 1) { const all = campos[i].map((c) => c.s).concat(sq(D.P[i].formulado)); if (toks.every((t) => all.some((s) => s.includes(t)))) return { n: 5, f: null }; }
    return null;
  }
  function busca(op) {
    let q = sq(S.q); const m = /^es0*(\d{1,5})$/.exec(q); if (m) q = 'es' + m[1].padStart(5, '0');
    const toks = S.q.split(/\s+/).map(sq).filter(Boolean), C = conjunto('cultivo'), A = conjunto('plaga'), r = [];
    D.P.forEach((p, i) => {
      if (!op.canc && p.estado !== 'Vigente') return;
      const c = q ? casa(i, q, toks) : { n: 0, f: null }; if (!c) return;
      const u = usosDe(i, C, A, op.grupo); if (u && !u.length) return;
      r.push({ i, p, c, u });
    });
    return r.sort((a, b) => a.c.n - b.c.n || (a.p.estado < b.p.estado ? 1 : a.p.estado > b.p.estado ? -1 : 0) || a.p.nombre.localeCompare(b.p.nombre, 'es'));
  }
  const etiqueta = (k) => { const s = S[k]; if (!s) return ''; if (s.cod == null) return `Contiene «${s.txt}»`; const x = tabla(k).find((y) => y[0] === s.cod); return x ? x[1].trim() : ''; };

  /* ---------- Piezas ---------- */
  const pill = (p) => (p.estado === 'Vigente' ? '<span class="pill in">Vigente</span>' : `<span class="pill over">CANCELADO${p.cancelacion ? ' el ' + f(p.cancelacion) : ''}</span>`);
  function dosis(a, b, u) {
    let n = '', nota = '';
    const t = a === b || b === 0 ? num(a) : num(a) + ' – ' + num(b);
    if (a === 0 && b === 0) n = 'El Registro trae 0: mira las condiciones';
    else if (b === 0) nota = 'El Registro solo da esta cifra';
    else if (a > b) n = 'En el Registro el mínimo es mayor que el máximo';
    return `<div><small>Dosis</small><b>${esc(t)} ${esc(trim(u) || '(sin unidad)')}</b>${n ? `<em>${n}</em>` : ''}${nota ? `<small>${nota}</small>` : ''}</div>`;
  }
  function plazo(z) { const v = trim(z); return `<div><small>Plazo de seguridad</small><b>${v === '' ? vacio : /^\d+$/.test(v) ? v + (v === '1' ? ' día' : ' días') : esc(z)}</b></div>`; }
  function uso(i, x, solo) {
    const U = D.U, u = U.usos[i][x.n], pl = esc(U.plagas[u[1]][1].trim());
    return `<div>${solo ? `<b>${pl}</b>` : `<b>${esc(U.cultivos[u[0]][1].trim())}</b> · ${pl}`}</div>${x.g ? '<div class="ga-gr">Autorizado para el grupo: mira en las condiciones si excluye tu cultivo</div>' : ''}<div class="ga-par">${dosis(u[2], u[3], U.unidades[u[4]])}${plazo(U.plazos[u[5]])}</div>`;
  }
  const alias = (r) => (r.c.f && !['reg', 'nombre', 'sust'].includes(r.c.f.k) ? r.c.f : null);
  function carta(r) {
    const p = r.p, al = alias(r), mas = r.u ? r.u.length - 3 : 0;
    return `<button type="button" class="ga-card" data-gaf="${esc(p.reg)}" data-gaa="${al ? esc(al.v) : ''}">
      ${al ? `<span class="ga-al"><b>${esc(al.v)}</b> → <b>${esc(p.nombre)}</b><br>${esc(al.k)}</span>` : ''}
      <span class="ga-nom">${esc(p.nombre)}</span><span class="ga-reg">${esc(p.reg)} ${pill(p)}</span><span class="small">${dato(p.formulado)}</span>
      ${r.u ? r.u.slice(0, 3).map((x) => `<span class="ga-uso">${uso(r.i, x)}</span>`).join('') + (mas > 0 ? `<span class="small">Y ${num(mas)} más que coincide${mas > 1 ? 'n' : ''}: toca para verlos</span>` : '')
        : `<span class="small">${p.n_usos ? num(p.n_usos) + (p.n_usos === 1 ? ' uso' : ' usos') + ' en el Registro' : 'Sin usos en el Registro descargado'}</span>`}</button>`;
  }

  /* ---------- Pestaña ---------- */
  function head() {
    pedir();
    const m = G.listo() ? G.meta() : null;
    return `<div class="kpis">${kpi('Productos vigentes', m ? num(m.recuentos.vigentes) : '—')}${kpi('Registro del MAPA a', m ? f(m.fecha) : '—')}</div>`;
  }
  const campo = (k, t, ph) => `<div class="ga-campo"><label class="fld"><span>${t}</span><input type="search" id="ga-${k}" role="combobox" aria-expanded="false" aria-controls="gal-${k}" autocomplete="off" spellcheck="false" placeholder="${ph}" value="${esc(etiqueta(k))}"${S[k] ? ' class="on"' : ''}></label><button type="button" class="ga-x" data-gax="${k}" aria-label="Quitar"${S[k] ? '' : ' hidden'}>✕</button><ul class="ga-lista" id="gal-${k}" role="listbox" hidden></ul></div>`;
  const sw = (k, t) => `<label class="ga-op"><input type="checkbox" data-gas="${k}"${S[k] ? ' checked' : ''}> ${t}</label>`;
  function view() {
    if (estado === 'fallo') return '<div class="empty">No se han podido cargar los datos del Registro. Abre la app con conexión la primera vez.<div class="actions"><button class="btn" data-gare>Reintentar</button></div></div>';
    if (estado !== 'ok') return '<div class="empty">Cargando el Registro del MAPA…</div>';
    const t = hoy(), av = (D.M.avisos || []).filter((x) => (!x.desde || x.desde <= t) && (!x.hasta || t <= x.hasta)), dias = Math.floor((new Date(t) - new Date(D.M.fecha)) / 864e5);
    return `<div class="ga">${dias > 21 ? `<div class="okline warn">Datos de hace ${dias} días. Abre la app con conexión y contrasta con la ficha oficial.</div>` : ''}
      ${av.map((x) => `<div class="okline warn"><b>${esc(x.titulo)}</b><div class="ga-txt">${esc(x.texto)}</div></div>`).join('')}
      <div class="ga-campo"><label class="fld"><span>Nombre, nº de registro o materia activa</span><input type="search" id="ga-q" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="Gesta 360, ES-00750, glifosato" value="${esc(S.q)}"></label><button type="button" class="ga-x" data-gax="q" aria-label="Borrar la búsqueda"${S.q ? '' : ' hidden'}>✕</button></div>
      <div class="ga-dos">${campo('cultivo', 'Cultivo', 'Todos')}${campo('plaga', 'Plaga o hierba', 'Todas')}</div>
      <div class="ga-ops">${sw('canc', 'Ver cancelados')}<span id="ga-gr"${S.cultivo || S.plaga ? '' : ' hidden'}>${sw('grupo', 'Sumar usos de grupo')}</span></div>
      <div id="ga-res">${resultados()}</div>
      <p class="small">Consulta, no recomendación: comprueba siempre la ficha oficial y la etiqueta. Los ceros, vacíos y «NP» salen como vienen en el Registro.</p></div>`;
  }
  function resultados() {
    const r = busca(S), n = r.length, hayF = S.cultivo || S.plaga, ex = [];
    const boton = (a, t) => `<button type="button" class="btn ga-mas" data-gab="${a}">${esc(t)}</button>`;
    if (!n) ex.push('<p class="small">Nada coincide con todo a la vez. Que no salga aquí no demuestra que no esté autorizado: compruébalo en el Registro oficial.</p>');
    if (!S.canc && (S.q || hayF)) { const k = busca({ ...S, canc: true }).length - n; if (k) ex.push(boton('canc', `Hay ${num(k)} cancelado${k > 1 ? 's' : ''} que coincide${k > 1 ? 'n' : ''}. Ver`)); }
    if (hayF && !S.grupo) {
      const k = busca({ ...S, grupo: true }).length - n;
      if (k) { const g = ['cultivo', 'plaga'].flatMap((z) => { const c = conjunto(z); return c && c.gr.size ? ['«' + [...c.gr].map((j) => tabla(z)[j]).sort((a, b) => raiz(z, b[0]).length - raiz(z, a[0]).length)[0][1].trim() + '»'] : []; }).join(' o ');
        ex.push(boton('grupo', `${num(k)} producto${k > 1 ? 's' : ''} más con el uso autorizado para un grupo que lo incluye, como ${g}. Sumar`)); }
    }
    const z = sq(S.q);
    if (z.length > 2) for (const d of D.M.denominaciones.sin_cruce.filter((x) => sq(x[1]).includes(z) || sq(x[0]) === z).slice(0, 5)) ex.push(`<p class="small">«${esc(d[1])}» figura en el listado de denominaciones comunes como ${esc(d[4])} (${esc(d[0])}), un número que no está en el Registro descargado${d[2] ? '. ' + esc(d[2]) : ''}. Compruébalo en el Registro oficial.</p>`);
    return `<p class="ga-n" role="status">${n === 1 ? '1 producto' : num(n) + ' productos'}${S.canc ? '' : n === 1 ? ' vigente' : ' vigentes'}</p>${ex.join('')}<div class="ga-res">${r.slice(0, lim).map(carta).join('')}</div>${n > lim ? boton('mas', 'Ver más productos') : ''}`;
  }
  /* Repinta solo los resultados y el estado de los filtros: así no se pierde lo que se está escribiendo */
  function pinta() {
    const v = $('#view'), res = $('#ga-res', v); if (!res) return;
    res.innerHTML = resultados();
    for (const k of ['cultivo', 'plaga']) { const e = $('#ga-' + k, v); if (document.activeElement !== e) e.value = etiqueta(k); e.classList.toggle('on', !!S[k]); $(`[data-gax="${k}"]`, v).hidden = !S[k]; }
    $('[data-gax="q"]', v).hidden = !S.q; $('#ga-gr', v).hidden = !(S.cultivo || S.plaga);
    $$('[data-gas]', v).forEach((c) => { c.checked = S[c.dataset.gas]; });
  }
  function selector(v, k) {
    const e = $('#ga-' + k, v), l = $('#gal-' + k, v); let ops = [], act = -1, sucio = false;
    const cierra = () => { l.hidden = true; e.setAttribute('aria-expanded', 'false'); };
    const elige = (s) => { sucio = false; S[k] = s; cierra(); lim = POR; e.value = etiqueta(k); pinta(); };
    const abre = () => {
      const t = sucio ? sq(e.value) : '';
      const m = tabla(k).map((x) => ({ x, s: sq(x[1]) })).filter((o) => o.s.includes(t)).sort((a, b) => (b.s.startsWith(t) - a.s.startsWith(t)) || a.x[1].trim().localeCompare(b.x[1].trim(), 'es'));
      ops = m.map((o) => ({ s: { cod: o.x[0] }, t: o.x[1].trim() }));
      if (t.length > 2 && m.length > 1) ops.unshift({ s: { txt: e.value.trim() }, t: `Todos los que contienen «${e.value.trim()}» (${m.length})` });
      ops = ops.slice(0, 80); act = -1;
      l.innerHTML = ops.length ? ops.map((o, i) => `<li role="option" id="gal-${k}${i}" data-i="${i}">${esc(o.t)}</li>`).join('') : '<li>Ninguno con ese nombre en el Registro</li>';
      l.scrollTop = 0; l.hidden = false; e.setAttribute('aria-expanded', 'true');
    };
    // Texto escrito sin elegir de la lista: exacto si existe; si no, «contiene». Nunca se ignora
    const confirma = () => { if (!sucio) return cierra(); const t = sq(e.value); if (!t) return elige(null); const x = tabla(k).find((y) => sq(y[1]) === t); elige(x ? { cod: x[0] } : { txt: e.value.trim() }); };
    e.onfocus = () => { e.select(); abre(); };
    e.oninput = () => { sucio = true; e.classList.remove('on'); abre(); };
    e.onblur = () => confirma();
    l.onmousedown = (ev) => ev.preventDefault();
    l.onclick = (ev) => { const b = ev.target.closest('[data-i]'); if (b) { elige(ops[+b.dataset.i].s); e.blur(); } };
    e.onkeydown = (ev) => {
      if (ev.key === 'Escape') cierra();
      else if (ev.key === 'Enter') { ev.preventDefault(); if (act >= 0) elige(ops[act].s); e.blur(); }
      else if (/^Arrow(Up|Down)$/.test(ev.key) && ops.length && !l.hidden) { ev.preventDefault(); act = (act + (ev.key === 'ArrowDown' ? 1 : -1) + ops.length) % ops.length; [...l.children].forEach((x, i) => x.classList.toggle('a', i === act)); l.children[act].scrollIntoView({ block: 'nearest' }); e.setAttribute('aria-activedescendant', l.children[act].id); }
    };
  }
  function wire(v) {
    const re = $('[data-gare]', v); if (re) re.onclick = () => { estado = 'nada'; renderAll(); };
    const q = $('#ga-q', v); if (!q) return;
    q.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { S.q = q.value; lim = POR; pinta(); }, 140); };
    q.onblur = () => { if (S.q !== q.value) { clearTimeout(tm); S.q = q.value; lim = POR; pinta(); } };
    q.onkeydown = (e) => { if (e.key === 'Enter') q.blur(); };
    selector(v, 'cultivo'); selector(v, 'plaga');
    $$('[data-gas]', v).forEach((c) => { c.onchange = () => { S[c.dataset.gas] = c.checked; lim = POR; pinta(); }; });
    $$('[data-gax]', v).forEach((b) => { b.onclick = () => { const k = b.dataset.gax; lim = POR; if (k === 'q') { S.q = q.value = ''; q.focus(); } else S[k] = null; pinta(); }; });
    $('#ga-res', v).onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.gaf) return ficha(b.dataset.gaf, b.dataset.gaa);
      if (b.dataset.gab === 'mas') lim += POR; else S[b.dataset.gab] = true;
      pinta();
    };
  }

  /* ---------- Ficha ---------- */
  function ficha(reg, nombre = '') {
    const p = G.producto(reg); if (!p) return;
    const i = D.P.indexOf(p), U = D.U, sel = usosDe(i, conjunto('cultivo'), conjunto('plaga'), S.grupo);
    let filtro = !!(sel && sel.length), txt = '', n = 30, det, d = p.caducidad && String(p.caducidad).slice(0, 10).replaceAll('/', '-') < hoy();
    const par = (t, v) => `<dt>${t}</dt><dd>${dato(v)}</dd>`, vig = p.estado === 'Vigente';
    const noms = [...p.denominaciones_comunes.map((x) => [x[0], 'Denominación común, listado del MAPA de ' + f(D.M.denominaciones.fecha) + (x[1] ? ' · ' + x[1] : '')]), ...p.otras_denominaciones.map((x) => [x, 'Otra denominación en el Registro']), ...p.otros_nombres.map((x) => [x, 'Otro nombre en el Registro'])];
    const body = openSheet(p.nombre, `<div class="ga">
      <p class="ga-reg">${esc(p.reg)} ${pill(p)}</p>${nombre ? `<p class="ga-al"><b>${esc(nombre)}</b> es otra denominación de este producto</p>` : ''}
      ${vig ? '' : `<div class="okline warn">Producto cancelado${p.cancelacion ? ' el ' + f(p.cancelacion) : ''}. Límite de venta en el Registro: ${f(p.limite_venta) || 'vacío'}.</div>`}
      ${vig && d ? `<div class="okline warn">Figura como vigente, pero la caducidad del Registro (${f(p.caducidad)}) ya ha pasado. Compruébalo en la ficha oficial.</div>` : ''}
      <div class="actions">${vig ? '<button class="btn primary" data-gar="">Usar en receta</button>' : ''}</div>
      <div class="ga-ofi"><a class="btn" href="${esc(G.pdf(p))}" target="_blank" rel="noopener">PDF del Ministerio</a><a class="btn" href="${esc(G.ficha(p))}" target="_blank" rel="noopener">Ficha oficial</a></div>
      <p class="small">Datos del Registro a ${f(D.M.fecha)}. Comprueba siempre la ficha oficial y la etiqueta.</p>
      <h3>${vig ? 'Usos autorizados' : 'Usos que tenía en el Registro'}</h3><div id="ga-cab"></div><div id="ga-usos"></div>
      <h3>Condiciones generales</h3><div class="ga-txt" id="ga-cond">Cargando…</div>
      <h3>Datos del producto</h3><dl class="ga-dl">${par('Formulado', p.formulado)}${par('Materias activas', p.sustancias.map((s) => `${s[0] || ''}${s[1] ? ' (' + s[1] + ')' : ''} ${s[2] == null ? '' : num(s[2])} ${s[3] || ''}`.trim()).join('\n'))}${par('Titular', p.titular)}${par('Fabricante', p.fabricante)}${par('Inscripción', f(p.inscripcion))}${par('Caducidad', f(p.caducidad))}${vig ? '' : par('Cancelación', f(p.cancelacion)) + par('Límite de venta', f(p.limite_venta))}</dl>
      ${noms.length ? `<h3>También se vende como</h3>${noms.some((x) => /P V\/D|P U\/A\/E/.test(x[1])) ? '<p class="small">P V/D: plazo de venta y distribución. P U/A/E: plazo de uso, almacenamiento y eliminación.</p>' : ''}<ul class="ga-noms">${noms.map((x) => `<li>${esc(x[0])}<small>${esc(x[1])}</small></li>`).join('')}</ul>` : ''}
      ${p.paralelas.length ? `<details class="more"><summary>Importaciones paralelas (${p.paralelas.length})</summary><ul class="ga-noms">${p.paralelas.map((x) => `<li>${esc(x[0] || '')}<small>${esc([x[2], x[1]].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul></details>` : ''}</div>`);
    const SIS = { F: 'F (aire libre)', G: 'G (invernadero)', I: 'I (interior)' };
    const usos = () => {
      const t = sq(txt); let L = filtro ? sel : U.usos[i].map((_, k) => ({ n: k, g: false })), prev = null, h = '';
      if (t) L = L.filter((x) => { const u = U.usos[i][x.n]; return sq(U.cultivos[u[0]][1] + U.plagas[u[1]][1]).includes(t); });
      for (const x of L.slice(0, n)) {
        const u = U.usos[i][x.n], e = det && det.uso(x.n);
        if (u[0] !== prev) { h += `<h4>${esc(U.cultivos[u[0]][1].trim())}</h4>`; prev = u[0]; }
        const vol = e && (e.vmin === 0 && e.vmax === 0 && !trim(e.uvol) ? '' : `${num(e.vmin)} – ${num(e.vmax)} ${e.uvol}`);
        h += `<div class="ga-uso">${uso(i, x, true)}${e && trim(e.cond) ? `<p class="ga-clamp">${esc(e.cond.replace(/\s+/g, ' '))}</p>` : ''}
          ${e ? `<details class="rgd"><summary>Condiciones y resto de datos</summary><dl class="ga-dl">${par('Condiciones del uso', e.cond)}${par('Aplicaciones', e.aplic)}${par('Intervalo', e.intervalo)}${par('Momento (BBCH)', e.bbch)}${par('Volumen de caldo', e.volumen)}${par('Volumen mín. – máx.', vol)}${par('Método', e.metodo)}${par('Sistema de cultivo', SIS[e.sistema] || e.sistema)}${par('Usuario', e.usuario)}${par('Ámbito', e.ambito)}${u[6] > 1 ? par('Filas iguales', u[6] + ' en el Registro') : ''}</dl></details>` : `<p class="small">${det === null ? 'No se han podido leer las condiciones: abre la ficha oficial.' : 'Cargando condiciones…'}</p>`}
          ${vig ? `<button type="button" class="lk" data-gar="${x.n}">Usar en receta con este uso</button>` : ''}</div>`;
      }
      if (!L.length) h = `<p class="small">${p.n_usos ? 'Ningún uso con ese texto.' : 'El Registro descargado no trae usos para este producto. Mira la ficha oficial.'}</p>`;
      if (L.length > n) h += `<button type="button" class="btn ga-mas" data-gam>Ver más usos (quedan ${num(L.length - n)})</button>`;
      $('#ga-usos', body).innerHTML = h;
    };
    const cabeza = () => {
      const tot = U.usos[i].length;
      $('#ga-cab', body).innerHTML = filtro ? `<p>${num(sel.length)} de ${num(tot)} coinciden con ${esc([etiqueta('cultivo'), etiqueta('plaga')].filter(Boolean).join(' + '))}.</p><button type="button" class="btn ga-mas" data-gat>Ver todos los usos</button>`
        : tot > 5 ? '<input type="search" id="ga-fu" aria-label="Filtrar estos usos por cultivo o plaga" placeholder="Filtrar por cultivo o plaga">' : '';
      const fu = $('#ga-fu', body); if (fu) fu.oninput = () => { txt = fu.value; n = 30; usos(); };
    };
    body.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.gar != null) receta(p, nombre, b.dataset.gar === '' ? null : U.usos[i][+b.dataset.gar]);
      else if (b.dataset.gam != null) { n += 30; usos(); }
      else if (b.dataset.gat != null) { filtro = false; n = 30; cabeza(); usos(); }
    };
    cabeza(); usos();
    G.detalle(p).then((x) => { det = x; }, () => { det = null; }).then(() => {
      if (!body.isConnected) return;
      $('#ga-cond', body).innerHTML = det ? dato(det.cond) : 'No se han podido leer. Abre la ficha oficial.'; usos();
    });
  }

  /* ---------- «Usar en receta»: abre un tratamiento nuevo con el producto puesto. La dosis la pone él ---------- */
  const TIPO = { SC: 'sc', FS: 'sc', CS: 'sc', WG: 'wp', WP: 'wp', SG: 'wp', SP: 'wp', SL: 'sl', EC: 'ec', EW: 'ec', ME: 'ec' };
  function receta(p, nombre, u) {
    const nom = nombre || p.nombre, cat = state.productos;
    // El que ya tiene en su catálogo: con ese nombre y, si no, con ese nº de registro
    const c = cat.find((x) => N(x.nombre) === N(nom)) || cat.find((x) => x.reg && x.reg === p.reg);
    const fo = (/\[([A-Z]{2})\]/.exec(p.formulado || '') || [])[1], tipo = (c && c.tipo) || TIPO[fo] || 'otro';
    const prod = { nombre: c ? c.nombre : nom, nuevo: !c, tipo, dv: '', du: ['WG', 'WP', 'SG', 'SP'].includes(fo) ? 'kg' : 'L', reg: p.reg };
    const base = { cultivo: '', problema: '', plazo: '', prods: [prod] };
    const uno = (k) => (S[k] && S[k].cod != null ? etiqueta(k) : '');
    base.cultivo = uno('cultivo'); base.problema = uno('plaga');
    if (u) {
      const U = D.U; base.cultivo = base.cultivo || U.cultivos[u[0]][1].trim(); base.problema = base.problema || U.plagas[u[1]][1].trim();
      prod.uso = G.clave(u); prod.usoMan = true;
      // Dos filas del Registro iguales salvo en el plazo: se pone ya el del uso elegido
      const g = D.U.usos[D.P.indexOf(p)].filter((x) => G.clave(x) === prod.uso), z = G.plazoDias(U.plazos[u[5]]);
      if (z && new Set(g.map((x) => U.plazos[x[5]])).size > 1) base.plazo = z + (z === 1 ? ' día' : ' días');
    }
    reopen(() => abrirTratForm({ base }));
  }
  return { head, view, wire, ficha };
})();
