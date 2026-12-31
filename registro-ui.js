'use strict';
/* 2.5.0 · Registro de Productos Fitosanitarios (MAPA) en las recetas: nº de registro, uso autorizado, dosis, plazo y nº de aplicaciones.
   El motor es gaia.js (el mismo del buscador GAIA y del panel de cuadernos). Aquí están la descarga de los datos y las pantallas.
   No recomienda: compara lo que pones con el Registro. Usa las funciones de app.js. */
const RG = (() => {
  const G = GAIA, dec = new TextDecoder();
  let abriendo = null, fallo = '';
  const det = new Map(); // nº de registro → condiciones ya leídas

  /* ---------- Datos: un único fichero por semana, guardado en el aparato ---------- */
  function abrir(pk) {
    const u8 = new Uint8Array(pk.buf), nl = u8.indexOf(10), donde = {};
    let p = nl + 1; for (const [n, b] of JSON.parse(dec.decode(u8.subarray(0, nl)))) { donde[n] = [p, p + b]; p += b; }
    return G.cargar(async (n) => JSON.parse(dec.decode(u8.subarray(...donde[n]))));
  }
  async function bajar() {
    const r = await fetch('gaia/actual.json', { cache: 'no-store' }); if (!r.ok) throw new Error('sin datos');
    const a = await r.json(), info = await dbGet('registroInfo');
    if (info && info.fichero === a.fichero) return false;
    if (!/^registro-[\w-]+\.txt$/.test(a.fichero)) throw new Error('nombre raro');
    const f = await fetch('gaia/' + a.fichero, { cache: 'no-store' }); if (!f.ok) throw new Error('sin datos');
    const buf = await f.arrayBuffer();
    if (buf.byteLength !== a.bytes) throw new Error('descarga a medias');
    if (window.crypto && crypto.subtle) { const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((x) => x.toString(16).padStart(2, '0')).join(''); if (h !== a.sha256) throw new Error('descarga dañada'); }
    await dbSet('registro', { buf }); await dbSet('registroInfo', { fichero: a.fichero, fecha: a.fecha });
    return true;
  }
  /* Deja los datos listos: los del aparato y, si no hay, los baja */
  function asegurar() {
    if (G.listo()) return Promise.resolve(true);
    if (!abriendo) abriendo = (async () => {
      let pk = await dbGet('registro');
      if (!pk) { await bajar(); pk = await dbGet('registro'); }
      await abrir(pk); fallo = ''; return true;
    })().catch((e) => { fallo = String(e.message || e); console.warn('Registro:', e); return false; }).finally(() => { abriendo = null; });
    return abriendo;
  }
  /* Al arrancar, en segundo plano: ¿hay datos más nuevos? Se usan desde la siguiente vez que se abra la app */
  const actualizar = () => { if (navigator.onLine !== false) bajar().catch(() => {}); };

  /* ---------- Qué producto es ---------- */
  const enCat = (nombre) => state.productos.find((x) => N(x.nombre) === N(nombre)) || {};
  const bonita = G.conMateria;
  function quien(p) {
    const nom = String(p.nombre || '').trim(); if (!nom) return { e: 'vacio' };
    if (p.busca && G.listo()) return { e: 'busca' };
    const c = enCat(nom), reg = p.no ? 'no' : p.reg || c.reg || '';
    if (reg === 'no') return { e: 'no' };
    if (!G.listo()) return reg ? { e: 'fuera', reg, ma: p.ma || c.ma || '' } : { e: 'sin' };
    if (reg) { const g = G.producto(reg); return g ? { e: 'si', g } : { e: 'fuera', reg, ma: p.ma || c.ma || '' }; }
    if (['fert', 'ph', 'ady'].includes(p.tipo)) return { e: 'aparte' };
    const x = G.exacto(nom); return x ? { e: 'si', g: x.p } : { e: 'busca' };
  }

  /* Nombre comercial del Registro, solo si el producto está anotado con otro nombre (p. ej. por su materia activa) */
  const comercial = (p, g) => { const n = G.sq(String(p.nombre).replace(/\([^)]*\)/g, ' ')); return n !== G.sq(G.materia(g)) && [g.nombre, ...g.denominaciones_comunes.map((d) => d[0]), ...g.otras_denominaciones, ...g.otros_nombres].some((x) => x && n.includes(G.sq(x))) ? '' : g.nombre; };
  /* «Nº registro ES-01234 · Materia activa», para la imagen, el texto y los informes */
  const pie = (p) => (p.reg ? (p.com ? p.com + ' · ' : '') + 'Nº registro ' + p.reg + (p.ma && N(p.ma) !== N(p.nombre) ? ' · ' + p.ma : '') : '');

  /* ---------- Uso autorizado: el que ya usaste, o el único que encaja; si hay duda, lo eliges ---------- */
  function ponUso(p, g) {
    const l = G.usosPara(g, ft.cultivo);
    if (p.uso && (p.usoMan || l.si.some((u) => u.clave === p.uso))) return l;
    p.uso = '';
    const antes = state.trat.filter((t) => N(t.problema) === N(ft.problema)).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    for (const t of antes) for (const y of t.prods || []) if (y.uso && y.reg === g.reg && l.si.some((u) => u.clave === y.uso)) { p.uso = y.uso; return l; }
    const ps = N(ft.problema).split(/[^a-z0-9]+/).filter((w) => w.length > 3).map((w) => w.replace(/s$/, ''));
    if (!ps.length || !l.si.length) return l;
    const top = l.si[0].cubre, xs = l.si.filter((u) => u.cubre === top && ps.every((w) => N(u.plaga).includes(w)));
    if (xs.length === 1) p.uso = xs[0].clave;
    return l;
  }
  const UD = { L: ['L', 1], ml: ['L', 0.001], kg: ['kg', 1], g: ['kg', 0.001] };
  const finForm = () => { const f = ft.fin && ft.fin !== '__otra' ? AL.finca(state, IX, ft.fin) : null; return f ? f.nombre : ft.finTxt; };
  function previos() {
    const fn = N(finForm()), cu = N(ft.cultivo);
    return state.trat.filter((t) => t.id !== ft.id && t.cli && t.cli === ft.cli && N(t.finNom) === fn && N(t.cultivo) === cu)
      .flatMap((t) => (t.prods || []).map((p) => ({ fecha: t.fecha, reg: p.reg || (enCat(p.nombre).reg !== 'no' && enCat(p.nombre).reg) || '', ma: p.ma || '', nombre: p.nombre })));
  }
  function revisa(p, g) {
    const n = parseNum(p.dv), [ud, f] = UD[AL.unidad(p.du)] || ['L', 1], dias = /\d+/.exec(ft.plazo || '');
    return G.revisar({ p: g, uso: p.uso, det: det.get(g.reg), cultivo: ft.cultivo, caldo: 1000, cant: isFinite(n) ? n * f : NaN, ud, fecha: ft.fecha, hoy: hoy(), plazo: dias ? dias[0] : String(ft.plazo || ''), nota: G.notaDe(g, String(p.nombre).replace(/\([^)]*\)/g, ' ')), previos: previos(), receta: true });
  }
  const resumen = (rs) => {
    const m = rs.filter((r) => r.k === 'mal'), v = rs.filter((r) => r.k === 'mira');
    return (m.length ? 'No cuadra: ' + m.map((r) => r.t).join(' ') : v.length ? 'Mirar: ' + v.map((r) => r.t).join(' ') : 'Cuadra con el Registro.') + ' [Registro ' + G.f2(G.meta().fecha) + ']';
  };

  /* ---------- Formulario ---------- */
  /* Tres zonas por producto (cabecera, revisión y motivo) que solo se repintan si cambian: así no se pierde lo que se está tocando */
  const pon = (el, h) => { if (el && el._h !== h) { el._h = h; el.innerHTML = h; return true; } return false; };
  function cabecera(p, i, q) {
    const chip = (reg, ma, extra) => `<div class="rgc"><div><b>${esc(reg)}</b>${ma ? ' · ' + esc(ma) : ''}</div><button type="button" class="lk" data-rc="${i}">Cambiar</button></div>${extra || ''}`;
    if (q.e === 'vacio') return '';
    if (q.e === 'sin') return `<div class="small">${fallo ? 'Registro del MAPA sin descargar: abre la app con conexión. La receta se puede guardar igual, sin nº de registro.' : 'Cargando el Registro del MAPA…'}</div>`;
    if (q.e === 'no') return `<div class="rgc"><div class="small">No es fitosanitario: sin nº de registro</div><button type="button" class="lk" data-rc="${i}">Cambiar</button></div>`;
    if (q.e === 'aparte') return `<div class="rgc"><div class="small">Sin nº de registro (no es fitosanitario)</div><button type="button" class="lk" data-rc="${i}">Buscarlo</button></div>`;
    if (q.e === 'fuera') return chip(q.reg, q.ma, `<div class="small">${G.listo() ? 'Ese número no está en el Registro descargado: compruébalo.' : fallo ? 'Sin revisar: falta descargar el Registro (abre la app con conexión).' : 'Cargando el Registro del MAPA…'}</div>`);
    if (q.e === 'busca') return `<div class="small">¿Qué producto es en el Registro? Elígelo una vez y se recuerda.</div>
      <input type="text" data-rb="${i}" autocomplete="off" aria-label="Buscar en el Registro" placeholder="Nombre, nº de registro o materia activa" value="${esc(p.q != null ? p.q : p.nombre)}">
      <div class="rgl" data-rl="${i}">${lista(p.q != null ? p.q : p.nombre, i)}</div>
      <div class="rgc"><button type="button" class="lk" data-rn="${i}">No es fitosanitario</button>${p.busca ? `<button type="button" class="lk" data-rv="${i}">Dejarlo como estaba</button>` : ''}</div>`;
    const g = q.g, l = ponUso(p, g), grupo = (t, xs) => (xs.length ? `<optgroup label="${esc(t)}">${xs.map((u) => opt(u.clave, u.clave, u.clave === p.uso)).join('')}</optgroup>` : '');
    const perdido = p.uso && ![...l.si, ...l.no].some((u) => u.clave === p.uso);
    return chip(g.reg, (N(g.nombre) !== N(p.nombre) ? g.nombre + ' · ' : '') + bonita(g), `<select data-ru="${i}" aria-label="Uso autorizado"><option value="">Uso autorizado: elige cultivo y plaga…</option>${perdido ? opt(p.uso, p.uso + ' (ya no está)', true) : ''}${grupo(l.cultivos.length ? 'Para ' + ft.cultivo : 'Para este cultivo', l.si)}${grupo('Otros cultivos', l.no)}</select>`);
  }
  function lista(q, i) {
    const xs = G.buscar(q, 40).filter((x) => x.p.estado === 'Vigente').slice(0, 8);
    return xs.length ? xs.map((x) => `<button type="button" data-rk="${i}" data-reg="${esc(x.p.reg)}"><b>${esc(x.nombre)}</b><span>${esc(x.p.reg)} · ${esc(bonita(x.p))}${x.p.titular ? ' · ' + esc(x.p.titular) : ''}</span></button>`).join('') : '<div class="small">Ninguno autorizado con ese texto.</div>';
  }
  const IC = { ok: '✓', mal: '✕', mira: '!' };
  function pintar() {
    const body = $('.sheet-body', sheetRoot); if (!body || !ft || !$('#tfProds', body)) return;
    const qs = ft.prods.map((p, i) => { const q = quien(p); pon($(`[data-rh="${i}"]`, body), cabecera(p, i, q)); return q; });
    if (G.listo()) pintarPlazo(body);
    let falta = false;
    qs.forEach((q, i) => {
      const p = ft.prods[i]; let html = ''; p.mal = false;
      if (q.e === 'si') {
        if (!det.has(q.g.reg)) { falta = true; G.detalle(q.g).then((d) => det.set(q.g.reg, d), () => det.set(q.g.reg, null)).then(pintar); html = '<div class="small">Revisando…</div>'; }
        else {
          const rs = revisa(p, q.g); p.mal = rs.some((r) => r.k === 'mal');
          const d = det.get(q.g.reg), u = p.uso && G.usosPara(q.g, ft.cultivo), us = u ? [...u.si, ...u.no].find((x) => x.clave === p.uso) : null, cond = d && us && d.uso(us.n) ? d.uso(us.n).cond : '';
          html = `<ul class="rgr">${rs.map((r) => `<li class="${r.k}"><i>${IC[r.k]}</i><span>${esc(r.t)}</span></li>`).join('')}</ul>${cond ? `<details class="rgd"><summary>Condiciones del Registro</summary><div>${esc(cond)}</div></details>` : ''}<div class="rgk"><a href="${esc(G.ficha(q.g))}" target="_blank" rel="noopener">Ficha oficial</a><a href="${esc(G.pdf(q.g))}" target="_blank" rel="noopener">PDF del Ministerio</a></div>`;
        }
      }
      pon($(`[data-rr="${i}"]`, body), html);
      const m = $(`[data-rmc="${i}"]`, body); if (m) m.hidden = !p.mal;
    });
    const f = $('#tfRegF', body);
    if (f) { const mt = G.listo() && G.meta(), viejo = mt && (new Date(hoy()) - new Date(mt.fecha)) / 864e5 > 21; f.textContent = mt ? `Revisado con el Registro del MAPA a ${G.f2(mt.fecha)}${viejo ? ': son datos antiguos, abre la app con conexión' : ''}. Comprueba siempre ficha y etiqueta.` : ''; }
    return !falta;
  }
  /* ---------- Plazo de seguridad automático (2.8.2) ----------
     Sale del producto y el cultivo, sin esperar a que se elija el uso: casi todos los productos tienen un único plazo por cultivo.
     Con varios productos manda el más largo. Si el de alguno no está claro, se deja vacío y se dice por qué: un plazo corto de más es peor que ninguno. */
  const NOPROC = /^(n\.?\s*[pa]\.?|n\/a|no\s+procede|no\s+relevante)$/i;
  const diasTxt = (n) => n + (n === 1 ? ' día' : ' días');
  /* → { op: [días o -1 si no procede], uso } o { duda: texto } */
  function plazoDe(p, g) {
    const l = G.usosPara(g, ft.cultivo), us = p.uso ? [...l.si, ...l.no].filter((u) => u.clave === p.uso) : l.si;
    if (!us.length) return { duda: p.uso ? 'el uso elegido ya no está en el Registro' : !l.cultivos.length ? (String(ft.cultivo || '').trim() ? 'no reconozco el cultivo: elige el uso autorizado' : 'falta el cultivo') : 'sin uso autorizado para ' + ft.cultivo };
    // Se miran todas las filas del Registro: puede haber dos iguales salvo en el plazo
    const { P, U } = G.datos(), cl = new Set(us.map((u) => u.clave)), txt = [...new Set(U.usos[P.indexOf(g)].filter((u) => cl.has(G.clave(u))).map((u) => U.plazos[u[5]].trim()))];
    const op = [], raros = [];
    for (const t of txt) { const d = G.plazoDias(t); if (d != null) op.push(d); else if (NOPROC.test(t)) op.push(-1); else raros.push(t); }
    if (raros.length) return { duda: !p.uso && txt.length > 1 ? 'depende del uso: elígelo' : raros[0] ? `el Registro dice «${raros.join(' / ')}»` : 'el Registro no lo indica' };
    return { op: [...new Set(op)].sort((a, b) => a - b) };
  }
  function plazoReceta() {
    const dudas = [], varios = []; let max = null, min = null, manda = '';
    for (const p of ft.prods) {
      const q = quien({ ...p, busca: false }); if (['vacio', 'no', 'aparte'].includes(q.e)) continue;
      const r = q.e === 'si' ? plazoDe(p, q.g) : { duda: q.e === 'fuera' ? 'su nº no está en el Registro' : 'elige abajo qué producto es' };
      if (r.duda) { dudas.push(`${p.nombre}: ${r.duda}`); continue; }
      const hi = r.op[r.op.length - 1]; if (r.op.length > 1) varios.push(`${p.nombre}: ${r.op.map((d) => (d < 0 ? 'no procede' : diasTxt(d))).join(' o ')}`);
      if (max === null || hi > max) { max = hi; manda = p.nombre; }
      if (min === null || r.op[0] > min) min = r.op[0];
    }
    return { dudas, varios, max, min, manda, auto: max === null || dudas.length ? '' : max < 0 ? 'No procede' : diasTxt(max) };
  }
  function pintarPlazo(body) {
    const inp = $('#tfPlazo', body), h = $('#tfPlazoH', body), r = plazoReceta(), { auto } = r; if (!inp) return;
    const suyo = () => inp.value.trim(), num = () => G.plazoDias(suyo());
    // Al repetir una receta o cargar una plantilla, si el plazo es el del Registro sigue siendo automático
    if (ft.plazoA === undefined && auto && suyo() && (N(suyo()) === N(auto) || (num() !== null && num() === r.max))) ft.plazoA = inp.value;
    if (document.activeElement !== inp && (!suyo() || inp.value === ft.plazoA)) {
      if (!(auto && num() !== null && num() === r.max)) inp.value = auto;
      ft.plazo = ft.plazoA = inp.value;
    }
    let t = '', mal = false;
    if (r.dudas.length) { mal = !suyo(); t = (suyo() ? 'Comprueba el plazo. ' : 'Plazo sin poner. ') + r.dudas.join('. ') + '.' + (r.max > 0 ? ` El resto pide ${diasTxt(r.max)}.` : ''); }
    else if (auto) {
      const v = r.varios.length ? ` Según el uso, ${r.varios.join('; ')}: elige el uso para afinarlo.` : '';
      if (inp.value === ft.plazoA) t = (ft.prods.filter((p) => p.nombre).length > 1 && r.max > 0 ? `Según el Registro: el más largo, por ${r.manda}.` : 'Según el Registro.') + ' Puedes cambiarlo.' + v;
      else { mal = r.min > 0 && (num() === null || num() < r.min); t = `Lo has puesto tú. El Registro ${r.max < 0 ? 'dice «no procede»' : 'pide ' + auto}.${v}`; }
    }
    if (h) { h.hidden = !t; h.classList.toggle('warn', mal); pon(h, esc(t) + (auto && t && inp.value !== ft.plazoA ? ` <button type="button" class="lk" data-rp="1">Poner ${esc(auto)}</button>` : '')); }
  }
  const zonas = (p, i) => `<div class="rg"><div data-rh="${i}"></div><div data-rr="${i}"></div><label class="fld" data-rmc="${i}" hidden><span>Motivo por el que lo pones así</span><input type="text" data-rm="${i}" autocomplete="off" placeholder="Ej. dosis acordada con la casa" value="${esc(p.mot || '')}"></label></div>`;
  function conectar(body) {
    const act = (e, k) => { const b = e.target.closest && e.target.closest(`[data-${k}]`); return b && body.contains(b) ? b : null; };
    const cambia = (i, fn) => { leerTratForm(body); fn(ft.prods[i]); pintar(); };
    body.onclick = (e) => {
      let b;
      if ((b = act(e, 'rp'))) { $('#tfPlazo', body).value = ''; leerTratForm(body); pintar(); }
      else if ((b = act(e, 'rk'))) cambia(+b.dataset.rk, (p) => { Object.assign(p, { reg: b.dataset.reg, no: false, busca: false, uso: '', usoMan: false, mot: '' }); delete p.q; });
      else if ((b = act(e, 'rc'))) cambia(+b.dataset.rc, (p) => { p.busca = true; delete p.q; });
      else if ((b = act(e, 'rv'))) cambia(+b.dataset.rv, (p) => { p.busca = false; delete p.q; });
      else if ((b = act(e, 'rn'))) cambia(+b.dataset.rn, (p) => { Object.assign(p, { reg: '', no: true, busca: false, uso: '', mot: '' }); delete p.q; });
    };
    body.oninput = (e) => { const b = e.target; if (b.dataset && b.dataset.rb != null) { ft.prods[+b.dataset.rb].q = b.value; const l = $(`[data-rl="${b.dataset.rb}"]`, body); if (l) l.innerHTML = lista(b.value, +b.dataset.rb); } };
    body.onchange = (e) => {
      if (!ft || !$('#tfProds', body)) return;
      const t = e.target; if (t.dataset && (t.dataset.rb != null || t.dataset.rm != null)) return;
      if (!body.contains(t)) return pintar(); // el formulario se ha redibujado entero
      leerTratForm(body);
      if (t.dataset && t.dataset.ru != null) { const p = ft.prods[+t.dataset.ru]; p.uso = t.value; p.usoMan = !!t.value; }
      pintar();
    };
    pintar();
    if (!G.listo()) asegurar().then(pintar);
  }
  /* Al guardar: termina de revisar y, si algo no cuadra, pide el motivo */
  async function lista_para_guardar(body) {
    if (abriendo) await abriendo;
    for (const p of ft.prods) { const q = quien(p); if (q.e === 'si' && !det.has(q.g.reg)) det.set(q.g.reg, await G.detalle(q.g).catch(() => null)); }
    if (!ft) return false;
    pintar(); leerTratForm(body);
    const i = ft.prods.findIndex((p) => p.nombre && p.mal && !String(p.mot || '').trim());
    if (i < 0) return true;
    const m = $(`[data-rm="${i}"]`, body); if (m) { m.scrollIntoView({ block: 'center' }); m.focus(); }
    toast(ft.prods[i].nombre + ' no cuadra con el Registro: corrígelo o escribe el motivo', true);
    return false;
  }
  /* Lo que se guarda con cada producto de la receta */
  function extra(p) {
    const q = quien({ ...p, busca: false });
    if (q.e === 'fuera') { const c = p.com || enCat(p.nombre).com; return { reg: q.reg, ...(q.ma ? { ma: q.ma } : {}), ...(c ? { com: c } : {}) }; }
    if (q.e !== 'si') return {};
    const o = { reg: q.g.reg, ma: bonita(q.g) };
    const com = comercial(p, q.g); if (com) o.com = com;
    if (p.uso) o.uso = p.uso;
    if (det.has(q.g.reg)) { const rs = revisa(p, q.g); o.rev = resumen(rs); if (rs.some((r) => r.k === 'mal') && String(p.mot || '').trim()) o.mot = p.mot.trim(); }
    return o;
  }
  /* Se recuerda en el catálogo qué producto del Registro es */
  function recordar(pc, p, x) { if (x.reg) { pc.reg = x.reg; if (x.ma) pc.ma = x.ma; if (x.com) pc.com = x.com; else delete pc.com; } else if (p.no) { pc.reg = 'no'; delete pc.ma; delete pc.com; } }
  /* 2.8.1: lo guardado antes sin concentración se completa una vez por aparato (catálogo y recetas). Se llama ya juntado con la hoja, para no pisar cambios de otro aparato */
  let completando = false;
  async function completar() {
    if (completando) return; completando = true;
    try {
      if (await dbGet('materiaConc')) return;
      const con = (x) => x.reg && x.reg !== 'no', lista = (s) => [...s.productos, ...s.trat.flatMap((t) => t.prods || [])].filter(con);
      if (lista(state).length) {
        if (!(await asegurar())) return;
        const cambia = (x) => G.completaMa(x.ma, x.reg) !== (x.ma || '');
        if (lista(state).some(cambia) && !commit((s) => { for (const x of lista(s)) if (cambia(x)) x.ma = G.completaMa(x.ma, x.reg); }, { render: false })) return;
      }
      await dbSet('materiaConc', 1);
    } catch (e) { console.warn('Materia activa:', e); } finally { completando = false; }
  }
  /* Detalle de la receta: la revisión, solo para él (no sale en la imagen) */
  function bloque(t) {
    const xs = (t.prods || []).filter((p) => p.rev); if (!xs.length) return '';
    return `<details class="more"><summary>Revisión con el Registro (no sale en la imagen)</summary>${xs.map((p) => `<div class="box"><b>${esc(p.nombre)} · ${esc(p.reg)}</b>${p.uso ? `<div class="small">${esc(p.uso)}</div>` : ''}<div>${esc(p.rev)}</div>${p.mot ? `<div><b>Motivo:</b> ${esc(p.mot)}</div>` : ''}</div>`).join('')}</details>`;
  }
  return { asegurar, actualizar, completar, zonas, conectar, pintar, lista: lista_para_guardar, extra, recordar, bloque, pie };
})();
