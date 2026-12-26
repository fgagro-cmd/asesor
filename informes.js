'use strict';
/* Asesor · FG Agro — Informes en PDF y Excel (desde 2.0.0).
   1) Cada informe se construye como un «modelo» sin DOM (título, filtros, tablas): se prueba con Node.
   2) El modelo se pinta en PDF (jsPDF + autotable, en vendor/) o en Excel (xlsx, en vendor/), en el propio aparato
      y sin conexión. Sin datos dentro del código. */
(function (root) {
  const AL = root.AL || (typeof require !== 'undefined' ? require('./logic.js') : null);
  const MX = root.MX || (typeof require !== 'undefined' ? require('./maestros.js') : null);
  const norm = (s) => MX.norm(s);

  /* ---------- formatos ---------- */
  const nf = (n, d = 2) => Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
  const eur = (n) => nf(n) + ' €';
  const fF = (t) => AL.fmtFecha(t);
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  const nomCli = (st, id) => { const c = AL.cliente(st, id); return c ? c.nombre : ''; };
  const enPeriodo = (f, o) => !!f && (!o.desde || f >= o.desde) && (!o.hasta || f <= o.hasta);
  const periodoTxt = (o) => (o.desde && o.hasta ? (o.desde === o.hasta ? 'El ' + fF(o.desde) : 'Del ' + fF(o.desde) + ' al ' + fF(o.hasta)) : o.desde ? 'Desde el ' + fF(o.desde) : o.hasta ? 'Hasta el ' + fF(o.hasta) : 'Todas las fechas');
  const MESL = AL.MES;
  /* Meses sin cobrar en texto corto, por año: «2026: Ene, Feb, Mar» */
  function mesesTxt(cuotas) {
    const por = new Map();
    for (const c of cuotas) { if (!por.has(c.y)) por.set(c.y, []); por.get(c.y).push(AL.MC[c.m]); }
    return [...por].map(([y, ms]) => y + ': ' + ms.join(', ')).join(' · ');
  }
  const prodsTxt = (t) => AL.ordenMezcla(t.prods).map((p, i) => (i + 1) + '. ' + p.nombre + (AL.dosisTxt(p) ? ' · ' + AL.dosisTxt(p) : '') + (p.reg ? ' (' + (p.com ? p.com + ', ' : '') + 'nº reg. ' + p.reg + ')' : '')).join('\n');
  const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').trim();

  const TIPOS = [
    { id: 'clientes', titulo: 'Clientes por cultivo', desc: 'Fincas de un cultivo con su superficie y última visita', icono: '🌳' },
    { id: 'visitas', titulo: 'Visitas', desc: 'Visitas de un periodo, de todos o de un cliente', icono: '📍' },
    { id: 'trat', titulo: 'Tratamientos', desc: 'Recomendaciones de un periodo, con productos y dosis', icono: '🧪' },
    { id: 'deudas', titulo: 'Deudas de asesoría', desc: 'Cuotas vencidas y trabajos puntuales sin cobrar', icono: '💶' },
    { id: 'extracto', titulo: 'Extracto de deuda', desc: 'Lo que debe un cliente, para mandárselo', icono: '🧾' },
    { id: 'anual', titulo: 'Resumen anual de cliente', desc: 'Visitas, tratamientos, planes y cobros de un año', icono: '📘' },
  ];

  /* ---------- modelos ----------
     { tipo, titulo, sub, orient: 'p'|'l', resumen: [[etiqueta, valor]], bloques: [{ titulo, cab, filas, pie, col }],
       nota, excel: [{ hoja, cab, filas, fechas: [i], euros: [i], anchos }], nombre, vacio } */
  function construir(tipo, o, ctx) {
    const f = { clientes: mClientes, visitas: mVisitas, trat: mTrat, deudas: mDeudas, extracto: mExtracto, anual: mAnual }[tipo];
    if (!f) throw new Error('Informe desconocido');
    return f(o || {}, ctx);
  }

  function mClientes(o, { st, ix, hoy }) {
    const fe = AL.fincasEstado(st, ix, hoy).filter((x) => AL.tieneCultivo(x.f, o.cultivo));
    fe.sort((a, b) => a.c.nombre.localeCompare(b.c.nombre, 'es') || a.f.nombre.localeCompare(b.f.nombre, 'es'));
    const filas = [], xl = [];
    let prev = null, ha = 0, conHa = 0;
    for (const x of fe) {
      const u = AL.ultimaDeCultivo(st, x.f.id, o.cultivo || null);
      const h = Number(x.f.ha); if (h > 0) { ha += h; conHa++; }
      filas.push([prev === x.c.id ? '' : x.c.nombre, x.f.nombre, (x.f.cultivos || []).join(', '), h > 0 ? nf(h) : '', x.e.ultima ? fF(x.e.ultima.fecha) : 'Sin visitas', x.e.dias == null ? '' : String(x.e.dias), (u && u.plagas) || '']);
      xl.push([x.c.nombre, x.f.nombre, (x.f.cultivos || []).join(', '), h > 0 ? h : '', x.e.ultima ? x.e.ultima.fecha : '', x.e.dias == null ? '' : x.e.dias, x.e.toca ? 'Sí' : 'No', (u && u.plagas) || '']);
      prev = x.c.id;
    }
    const nCli = new Set(fe.map((x) => x.c.id)).size;
    const cab = ['Cliente', 'Finca', 'Cultivos', 'Sup. (ha)', 'Última visita', 'Días', o.cultivo ? 'Plagas en la última visita (' + o.cultivo + ')' : 'Plagas en la última visita'];
    return {
      tipo: 'clientes', titulo: 'Clientes por cultivo', sub: (o.cultivo ? 'Cultivo: ' + o.cultivo : 'Todos los cultivos') + ' · fincas de los clientes de asesoramiento', orient: 'l',
      resumen: [['Clientes', String(nCli)], ['Fincas', String(fe.length)], ...(conHa ? [['Superficie', nf(ha) + ' ha' + (conHa < fe.length ? ' (' + conHa + ' con dato)' : '')]] : []), ['Tocan visitar', String(fe.filter((x) => x.e.toca).length)]],
      bloques: [{ cab, filas, col: { 0: { cellWidth: 44, fontStyle: 'bold' }, 1: { cellWidth: 40 }, 3: { halign: 'right', cellWidth: 18 }, 4: { cellWidth: 24 }, 5: { halign: 'right', cellWidth: 13 } } }],
      excel: [{ hoja: 'Clientes por cultivo', cab: ['Cliente', 'Finca', 'Cultivos', 'Superficie (ha)', 'Última visita', 'Días sin visitar', 'Toca visitar', 'Plagas en la última visita'], filas: xl, fechas: [4], num: { 3: '#,##0.00', 5: '0' }, anchos: [28, 24, 26, 12, 13, 10, 10, 40] }],
      nombre: 'Clientes ' + (o.cultivo || 'todos los cultivos') + ' ' + hoy, vacio: !fe.length,
    };
  }

  function visitasDe(st, o) {
    return st.visitas.filter((v) => enPeriodo(v.fecha, o) && (!o.cli || v.cli === o.cli) && (!o.cultivo || (v.cultivos || []).some((c) => norm(c.c) === norm(o.cultivo))))
      .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '') || (a.ts || 0) - (b.ts || 0));
  }
  function mVisitas(o, { st, hoy }) {
    const L = visitasDe(st, o), uno = !!o.cli;
    const filas = [], xl = [];
    for (const v of L) {
      const cvs = (v.cultivos || []).filter((c) => !o.cultivo || norm(c.c) === norm(o.cultivo));
      (cvs.length ? cvs : [{ c: '', fen: '', plagas: {} }]).forEach((c, i) => {
        const acc = v.accion ? v.accion + (v.seg ? ' (para el ' + fF(v.seg) + ')' : '') + (v.hecho ? ' · hecho' : '') : '';
        const base = [i ? '' : fF(v.fecha), ...(uno ? [] : [i ? '' : nomCli(st, v.cli)]), i ? '' : v.finNom || '', c.c || '', c.fen || '', AL.textoPlagas(c.plagas) || (c.c ? 'Sin plagas' : ''), i ? '' : v.obs || '', i ? '' : acc];
        filas.push(base);
        xl.push([v.fecha, nomCli(st, v.cli), v.finNom || '', c.c || '', c.fen || '', AL.textoPlagas(c.plagas), i ? '' : v.obs || '', i ? '' : v.accion || '', i ? '' : (v.accion ? v.seg || '' : ''), i ? '' : (v.accion ? (v.hecho ? 'Sí' : 'No') : '')]);
      });
    }
    const cab = ['Fecha', ...(uno ? [] : ['Cliente']), 'Finca', 'Cultivo', 'Estado fenológico', 'Plagas y enfermedades', 'Observaciones', 'Acción pendiente'];
    const col = uno ? { 0: { cellWidth: 19 }, 1: { cellWidth: 30, fontStyle: 'bold' }, 2: { cellWidth: 24 }, 3: { cellWidth: 30 }, 4: { cellWidth: 48 } }
      : { 0: { cellWidth: 19 }, 1: { cellWidth: 32, fontStyle: 'bold' }, 2: { cellWidth: 28 }, 3: { cellWidth: 22 }, 4: { cellWidth: 26 }, 5: { cellWidth: 42 } };
    const nombre = uno ? nomCli(st, o.cli) : '';
    return {
      tipo: 'visitas', titulo: 'Informe de visitas' + (uno ? ' · ' + nombre : ''), sub: [periodoTxt(o), uno ? '' : 'Todos los clientes', o.cultivo ? 'Cultivo: ' + o.cultivo : ''].filter(Boolean).join(' · '), orient: 'l',
      resumen: [['Visitas', String(L.length)], ['Fincas', String(new Set(L.map((v) => v.fin || v.finNom)).size)], ...(uno ? [] : [['Clientes', String(new Set(L.map((v) => v.cli)).size)]])],
      bloques: [{ cab, filas, col }],
      excel: [{ hoja: 'Visitas', cab: ['Fecha', 'Cliente', 'Finca', 'Cultivo', 'Estado fenológico', 'Plagas y enfermedades', 'Observaciones', 'Acción pendiente', 'Seguimiento', 'Hecho'], filas: xl, fechas: [0, 8], anchos: [11, 26, 22, 14, 18, 36, 40, 32, 11, 7] }],
      nombre: 'Visitas ' + (uno ? nombre + ' ' : '') + (o.cultivo ? o.cultivo + ' ' : '') + (o.desde || '') + (o.hasta && o.hasta !== o.desde ? ' a ' + o.hasta : ''), vacio: !L.length,
    };
  }

  function tratDe(st, o) {
    return st.trat.filter((t) => enPeriodo(t.fecha, o) && (!o.cli || t.cli === o.cli) && (!o.cultivo || norm(t.cultivo) === norm(o.cultivo)))
      .sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '') || (a.ts || 0) - (b.ts || 0));
  }
  function mTrat(o, { st }) {
    const L = tratDe(st, o), uno = !!o.cli;
    const filas = L.map((t) => [fF(t.fecha), ...(uno ? [] : [nomCli(st, t.cli)]), t.finNom || '', t.cultivo || '', t.problema || '', prodsTxt(t), t.plazo || '', [t.cond, t.obs].filter(Boolean).join('\n')]);
    const xl = [];
    for (const t of L) {
      const prods = AL.ordenMezcla(t.prods);
      const base = [t.fecha, nomCli(st, t.cli), t.finNom || '', t.cultivo || '', t.problema || '', t.plazo || ''];
      if (!prods.length) xl.push([...base, '', '', '', '', '', t.cond || '', t.obs || '']);
      prods.forEach((p, i) => { const n = Number(String(p.dv || '').replace(',', '.')); xl.push([...base, i + 1, p.nombre, AL.formInfo(p.tipo).label, String(p.dv || '').trim() === '' ? '' : (isFinite(n) ? n : p.dv), AL.unidad(p.du), t.cond || '', t.obs || '', p.reg || '', p.ma || '']); });
    }
    const cab = ['Fecha', ...(uno ? [] : ['Cliente']), 'Finca', 'Cultivo', 'Problema', 'Productos · dosis /1000 L (orden de mezcla)', 'Plazo de seguridad', 'Condiciones y observaciones'];
    const col = uno ? { 0: { cellWidth: 19 }, 1: { cellWidth: 30, fontStyle: 'bold' }, 2: { cellWidth: 22 }, 3: { cellWidth: 36 }, 4: { cellWidth: 70 }, 5: { cellWidth: 24 } }
      : { 0: { cellWidth: 19 }, 1: { cellWidth: 32, fontStyle: 'bold' }, 2: { cellWidth: 26 }, 3: { cellWidth: 20 }, 4: { cellWidth: 32 }, 5: { cellWidth: 64 }, 6: { cellWidth: 22 } };
    const nombre = uno ? nomCli(st, o.cli) : '';
    return {
      tipo: 'trat', titulo: 'Tratamientos recomendados' + (uno ? ' · ' + nombre : ''), sub: [periodoTxt(o), uno ? '' : 'Todos los clientes', o.cultivo ? 'Cultivo: ' + o.cultivo : ''].filter(Boolean).join(' · '), orient: 'l',
      resumen: [['Tratamientos', String(L.length)], ...(uno ? [] : [['Clientes', String(new Set(L.map((t) => t.cli)).size)]])],
      bloques: [{ cab, filas, col }],
      nota: 'Orden de mezcla orientativo según el tipo de formulación. Verifica la compatibilidad y las condiciones de la etiqueta de cada producto.',
      excel: [{ hoja: 'Tratamientos', cab: ['Fecha', 'Cliente', 'Finca', 'Cultivo', 'Problema', 'Plazo de seguridad', 'Nº mezcla', 'Producto', 'Formulación', 'Dosis /1000 L', 'Unidad', 'Condiciones de aplicación', 'Observaciones', 'Nº registro', 'Materia activa'], filas: xl, fechas: [0], num: { 6: '0', 9: '#,##0.###' }, anchos: [11, 24, 20, 14, 22, 16, 9, 26, 28, 12, 8, 40, 40, 13, 28] }],
      nombre: 'Tratamientos ' + (uno ? nombre + ' ' : '') + (o.cultivo ? o.cultivo + ' ' : '') + (o.desde || '') + (o.hasta && o.hasta !== o.desde ? ' a ' + o.hasta : ''), vacio: !L.length,
    };
  }

  function mDeudas(o, { st, hoy }) {
    const D = AL.deudas(st, hoy);
    const tC = D.reduce((a, d) => a + d.tCuotas, 0), tP = D.reduce((a, d) => a + d.tPunt, 0);
    const filas = D.map((d) => [nomCli(st, d.cli), mesesTxt(d.cuotas) || '—', d.tCuotas ? eur(d.tCuotas) : '—', d.tPunt ? eur(d.tPunt) + (d.puntuales.length > 1 ? ' (' + d.puntuales.length + ')' : '') : '—', eur(d.total)]);
    const det = [];
    for (const d of D) {
      for (const c of d.cuotas) det.push([nomCli(st, d.cli), 'Cuota de asesoramiento', c.y, MESL[c.m], '', c.imp]);
      for (const p of d.puntuales) det.push([nomCli(st, d.cli), AL.conceptoPuntual(p), Number(String(p.fecha).slice(0, 4)), MESL[Number(String(p.fecha).slice(5, 7)) - 1] || '', p.fecha || '', Number(p.importe) || 0]);
    }
    return {
      tipo: 'deudas', titulo: 'Deudas de asesoría', sub: 'A ' + fF(hoy) + ' · cuotas vencidas sin cobrar (el mes en curso incluido, se cobra por adelantado) y trabajos puntuales sin cobrar', orient: 'p',
      resumen: [['Clientes', String(D.length)], ['Cuotas', eur(tC)], ['Puntuales', eur(tP)], ['Total', eur(tC + tP)]],
      bloques: [{ cab: ['Cliente', 'Meses sin cobrar', 'Cuotas', 'Puntuales', 'Total'], filas, pie: D.length ? ['Total', '', eur(tC), eur(tP), eur(tC + tP)] : null, col: { 0: { cellWidth: 46, fontStyle: 'bold' }, 2: { halign: 'right', cellWidth: 24 }, 3: { halign: 'right', cellWidth: 26 }, 4: { halign: 'right', cellWidth: 24, fontStyle: 'bold' } } }],
      excel: [
        { hoja: 'Deudas', cab: ['Cliente', 'Meses sin cobrar', 'Cuotas (€)', 'Puntuales (€)', 'Total (€)'], filas: D.map((d) => [nomCli(st, d.cli), mesesTxt(d.cuotas), d.tCuotas, d.tPunt, d.total]), euros: [2, 3, 4], anchos: [30, 50, 12, 12, 12] },
        { hoja: 'Detalle', cab: ['Cliente', 'Concepto', 'Año', 'Mes', 'Fecha', 'Importe (€)'], filas: det, fechas: [4], euros: [5], num: { 2: '0' }, anchos: [30, 50, 7, 12, 11, 12] },
      ],
      nombre: 'Deudas asesoria ' + hoy, vacio: !D.length,
    };
  }

  function mExtracto(o, { st, hoy, ajustes }) {
    const c = AL.cliente(st, o.cli);
    if (!c) throw new Error('Elige el cliente');
    const d = AL.deudas(st, hoy).find((x) => x.cli === o.cli) || { cuotas: [], puntuales: [], tCuotas: 0, tPunt: 0, total: 0 };
    const filas = [
      ...d.cuotas.map((q) => ['Cuota de asesoramiento', MESL[q.m] + ' ' + q.y, eur(q.imp)]),
      ...d.puntuales.map((p) => ['Trabajo puntual · ' + [p.tipo, p.finNom, p.texto].filter(Boolean).join(' · '), fF(p.fecha), eur(Number(p.importe) || 0)]),
    ];
    const nota = String((ajustes && ajustes.notaExtracto != null) ? ajustes.notaExtracto : 'Importes sin IVA.').trim();
    return {
      tipo: 'extracto', titulo: 'Extracto de cuenta · ' + c.nombre, sub: 'Importes pendientes de pago a ' + fF(hoy), orient: 'p',
      resumen: [['Cliente', c.nombre], ['Conceptos', String(filas.length)], ['Total pendiente', eur(d.total)]],
      bloques: [{ cab: ['Concepto', 'Periodo / fecha', 'Importe'], filas, pie: filas.length ? ['Total pendiente', '', eur(d.total)] : null, col: { 1: { cellWidth: 36 }, 2: { halign: 'right', cellWidth: 30 } } }],
      nota,
      excel: [{ hoja: 'Extracto', cab: ['Concepto', 'Periodo / fecha', 'Importe (€)'], filas: [...d.cuotas.map((q) => ['Cuota de asesoramiento', MESL[q.m] + ' ' + q.y, q.imp]), ...d.puntuales.map((p) => ['Trabajo puntual · ' + [p.tipo, p.finNom, p.texto].filter(Boolean).join(' · '), fF(p.fecha), Number(p.importe) || 0]), ['Total pendiente', '', d.total]], euros: [2], anchos: [60, 18, 14] }],
      nombre: 'Extracto ' + c.nombre + ' ' + hoy, vacio: !filas.length, vacioTxt: c.nombre + ' no tiene nada pendiente de pago.',
    };
  }

  function mAnual(o, { st, ix, hoy }) {
    const c = AL.cliente(st, o.cli);
    if (!c) throw new Error('Elige el cliente');
    const y = Number(o.y) || Number(String(hoy).slice(0, 4));
    const per = { desde: y + '-01-01', hasta: y + '-12-31' };
    const fs = AL.fincasDe(st, ix, c.id);
    const ha = fs.reduce((a, f) => a + (Number(f.ha) > 0 ? Number(f.ha) : 0), 0);
    const vis = visitasDe(st, { ...per, cli: c.id }), tr = tratDe(st, { ...per, cli: c.id });
    const pun = (st.puntuales || []).filter((p) => p.cli === c.id && String(p.fecha || '').startsWith(String(y))).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
    const r = (st.años[y] || {})[c.id];
    const bloques = [];
    bloques.push({ titulo: 'Fincas', cab: ['Finca', 'Cultivos', 'Sup. (ha)'], filas: fs.map((f) => [f.nombre, (f.cultivos || []).join(', '), Number(f.ha) > 0 ? nf(f.ha) : '']), col: { 0: { cellWidth: 60, fontStyle: 'bold' }, 2: { halign: 'right', cellWidth: 22 } } });
    const fv = [];
    for (const v of vis) (v.cultivos.length ? v.cultivos : [{ c: '', fen: '', plagas: {} }]).forEach((cv, i) => fv.push([i ? '' : fF(v.fecha), i ? '' : v.finNom || '', cv.c || '', cv.fen || '', AL.textoPlagas(cv.plagas) || (cv.c ? 'Sin plagas' : ''), i ? '' : v.obs || '']));
    bloques.push({ titulo: 'Visitas (' + vis.length + ')', cab: ['Fecha', 'Finca', 'Cultivo', 'Estado fenológico', 'Plagas y enfermedades', 'Observaciones'], filas: fv, col: { 0: { cellWidth: 21 }, 1: { cellWidth: 26 }, 2: { cellWidth: 20 }, 3: { cellWidth: 26 }, 4: { cellWidth: 40 } }, vacioTxt: 'Sin visitas en ' + y + '.' });
    bloques.push({ titulo: 'Tratamientos recomendados (' + tr.length + ')', cab: ['Fecha', 'Finca', 'Cultivo', 'Problema', 'Productos · dosis /1000 L'], filas: tr.map((t) => [fF(t.fecha), t.finNom || '', t.cultivo || '', t.problema || '', prodsTxt(t)]), col: { 0: { cellWidth: 21 }, 1: { cellWidth: 28 }, 2: { cellWidth: 22 }, 3: { cellWidth: 36 } }, vacioTxt: 'Sin tratamientos en ' + y + '.' });
    const resumen = [['Cliente', c.nombre], ['Año', String(y)], ['Fincas', String(fs.length) + (ha ? ' · ' + nf(ha) + ' ha' : '')], ['Visitas', String(vis.length)], ['Tratamientos', String(tr.length)]];
    const xl = [];
    if (r) {
      const enR = (m) => AL.enRango(c, y, m);
      if (r.planes > 0) {
        bloques.push({ titulo: 'Planes de abonado · ' + plural(r.planes, 'plan', 'planes') + ' al mes', cab: AL.MC, filas: [AL.MC.map((_, m) => (!enR(m) ? '—' : { E: 'Enviado', N: 'No', A: 'N/A' }[r.env[m]] || ''))], compacta: true });
        const env = AL.MC.filter((_, m) => enR(m) && r.env[m] === 'E').length, base = AL.MC.filter((_, m) => enR(m) && r.env[m] !== 'A').length;
        resumen.push(['Meses con plan enviado', env + ' de ' + base]);
      }
      let tot = 0, cob = 0, venc = 0;
      const mh = String(hoy).slice(0, 7);
      for (let m = 0; m < 12; m++) if (enR(m)) { const imp = Number(r.imp[m]) || 0; tot += imp; if (r.cob[m]) cob += imp; else if (AL.ym(y, m) <= mh) venc += imp; }
      bloques.push({ titulo: 'Cuotas de asesoramiento ' + y, cab: ['', ...AL.MC], filas: [['Importe', ...AL.MC.map((_, m) => (enR(m) ? nf(Number(r.imp[m]) || 0, 0) : '—'))], ['Cobrado', ...AL.MC.map((_, m) => (!enR(m) ? '—' : r.cob[m] ? 'Sí' : AL.ym(y, m) <= mh ? 'No' : ''))]], compacta: true, nota: 'Total ' + eur(tot) + ' · cobrado ' + eur(cob) + (venc ? ' · vencido sin cobrar ' + eur(venc) : '') });
      resumen.push(['Cuotas ' + y, eur(tot)]);
      for (let m = 0; m < 12; m++) xl.push([y, MESL[m], r.planes > 0 && enR(m) ? AL.ESTADO_TXT[r.env[m]] : '', enR(m) ? Number(r.imp[m]) || 0 : '', enR(m) ? (r.cob[m] ? 'Sí' : 'No') : '']);
    }
    if (pun.length) bloques.push({ titulo: 'Trabajos puntuales (' + pun.length + ')', cab: ['Fecha', 'Trabajo', 'Finca', 'Importe', 'Cobrado'], filas: pun.map((p) => [fF(p.fecha), [p.tipo, p.texto].filter(Boolean).join(' · '), p.finNom || '', eur(Number(p.importe) || 0), p.cobrado ? 'Sí' : 'No']), col: { 0: { cellWidth: 21 }, 3: { halign: 'right', cellWidth: 24 }, 4: { cellWidth: 16 } } });
    const xv = []; for (const v of vis) (v.cultivos.length ? v.cultivos : [{ c: '', fen: '', plagas: {} }]).forEach((cv, i) => xv.push([v.fecha, v.finNom || '', cv.c || '', cv.fen || '', AL.textoPlagas(cv.plagas), i ? '' : v.obs || '']));
    return {
      tipo: 'anual', titulo: 'Resumen ' + y + ' · ' + c.nombre, sub: 'Asesoramiento del 1 de enero al 31 de diciembre de ' + y + (y === Number(String(hoy).slice(0, 4)) ? ' (a ' + fF(hoy) + ')' : ''), orient: 'p',
      resumen, bloques,
      excel: [
        { hoja: 'Fincas', cab: ['Finca', 'Cultivos', 'Superficie (ha)'], filas: fs.map((f) => [f.nombre, (f.cultivos || []).join(', '), Number(f.ha) > 0 ? Number(f.ha) : '']), num: { 2: '#,##0.00' }, anchos: [28, 36, 14] },
        { hoja: 'Visitas', cab: ['Fecha', 'Finca', 'Cultivo', 'Estado fenológico', 'Plagas y enfermedades', 'Observaciones'], filas: xv, fechas: [0], anchos: [11, 22, 14, 18, 36, 40] },
        { hoja: 'Tratamientos', cab: ['Fecha', 'Finca', 'Cultivo', 'Problema', 'Productos', 'Plazo de seguridad'], filas: tr.map((t) => [t.fecha, t.finNom || '', t.cultivo || '', t.problema || '', prodsTxt(t).replace(/\n/g, ' · '), t.plazo || '']), fechas: [0], anchos: [11, 22, 14, 24, 60, 16] },
        ...(r ? [{ hoja: 'Planes y cuotas', cab: ['Año', 'Mes', 'Plan de abonado', 'Cuota (€)', 'Cobrado'], filas: xl, euros: [3], num: { 0: '0' }, anchos: [7, 12, 16, 12, 9] }] : []),
        ...(pun.length ? [{ hoja: 'Trabajos puntuales', cab: ['Fecha', 'Tipo', 'Descripción', 'Finca', 'Importe (€)', 'Cobrado'], filas: pun.map((p) => [p.fecha, p.tipo || '', p.texto || '', p.finNom || '', Number(p.importe) || 0, p.cobrado ? 'Sí' : 'No']), fechas: [0], euros: [4], anchos: [11, 16, 36, 20, 12, 9] }] : []),
      ],
      nombre: 'Resumen ' + y + ' ' + c.nombre, vacio: !fs.length && !vis.length && !tr.length && !r && !pun.length,
    };
  }

  /* ---------- PDF ---------- */
  // Las letras estándar del PDF (Helvetica) solo tienen el juego latino: se quitan los emojis y símbolos raros
  const limpiar = (s) => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...')
    .replace(/[^\n\t\x20-\x7E -ÿ€–—•]/g, '').replace(/[ \t]+\n/g, '\n').trim();
  const VERDE = [31, 95, 59], TINTA = [24, 36, 29], GRIS = [102, 122, 110], LINEA = [225, 232, 226], SUAVE = [244, 246, 243], VERDE_SUAVE = [224, 242, 231];

  function pdf(model, cfg) {
    const { jsPDF } = root.jspdf;
    const doc = new jsPDF({ orientation: model.orient === 'l' ? 'landscape' : 'portrait', unit: 'mm', format: 'a4', compress: true });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 12, TOP = 26;
    const fs = model.orient === 'l' ? 8.3 : 8.8;
    doc.setProperties({ title: limpiar(model.titulo), author: limpiar(cfg.marca || ''), creator: 'Asesor' });
    // Filtros y cifras (solo en la primera página)
    let y = TOP + 4;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...GRIS);
    const sub = doc.splitTextToSize(limpiar(model.sub), W - 2 * M);
    doc.text(sub, M, y); y += sub.length * 4.2 + 1.5;
    if (model.resumen && model.resumen.length) {
      let x = M;
      for (const [k, v] of model.resumen) {
        const kt = limpiar(k), vt = limpiar(v);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
        const wk = doc.getTextWidth(kt);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5);
        const wv = doc.getTextWidth(vt);
        const w = Math.max(wk, wv) + 8;
        if (x + w > W - M) { x = M; y += 13; }
        doc.setFillColor(...SUAVE); doc.setDrawColor(...LINEA); doc.roundedRect(x, y, w, 11, 1.6, 1.6, 'FD');
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...GRIS); doc.text(kt, x + 4, y + 4.2);
        doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...TINTA); doc.text(vt, x + 4, y + 9);
        x += w + 3;
      }
      y += 16;
    }
    const tabla = (b) => {
      const opts = {
        startY: y, margin: { top: TOP + 2, bottom: 16, left: M, right: M }, theme: 'grid',
        head: [b.cab.map(limpiar)], body: b.filas.map((f) => f.map(limpiar)),
        styles: { font: 'helvetica', fontSize: b.compacta ? fs - 0.6 : fs, cellPadding: b.compacta ? 1.3 : 1.8, overflow: 'linebreak', lineColor: LINEA, lineWidth: 0.15, textColor: TINTA, valign: 'top', halign: b.compacta ? 'center' : 'left' },
        headStyles: { fillColor: VERDE, textColor: 255, fontStyle: 'bold', lineColor: VERDE },
        alternateRowStyles: { fillColor: SUAVE },
        columnStyles: b.col || {},
        rowPageBreak: 'avoid',
        // La alineación de cada columna también en la cabecera y en el total
        didParseCell: (d) => { const c = (b.col || {})[d.column.index]; if (c && c.halign && d.section !== 'body') d.cell.styles.halign = c.halign; },
      };
      if (b.pie) { opts.foot = [b.pie.map(limpiar)]; opts.showFoot = 'lastPage'; opts.footStyles = { fillColor: VERDE_SUAVE, textColor: TINTA, fontStyle: 'bold', lineColor: LINEA }; }
      doc.autoTable(opts);
      y = doc.lastAutoTable.finalY + 3;
    };
    const espacio = (n) => { if (y + n > H - 18) { doc.addPage(); y = TOP + 4; } };
    for (const b of model.bloques) {
      if (b.titulo) {
        espacio(18);
        y += 3; doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...VERDE); doc.text(limpiar(b.titulo), M, y); y += 2.5;
      }
      if (b.filas.length) tabla(b);
      else { y += 3; doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...GRIS); doc.text(limpiar(b.vacioTxt || 'Sin datos.'), M, y); y += 4; }
      if (b.nota) { espacio(8); y += 2; doc.setFont('helvetica', 'normal'); doc.setFontSize(8.8); doc.setTextColor(...TINTA); doc.text(limpiar(b.nota), M, y); y += 4; }
      y += 3;
    }
    if (model.nota) {
      const t = doc.splitTextToSize(limpiar(model.nota), W - 2 * M);
      espacio(t.length * 4 + 6);
      y += 2; doc.setFont('helvetica', 'italic'); doc.setFontSize(8.5); doc.setTextColor(...GRIS); doc.text(t, M, y);
    }
    // Cabecera y pie en todas las páginas
    const n = doc.getNumberOfPages();
    const contacto = limpiar([cfg.titular, cfg.telefono, cfg.email].filter(Boolean).join('  ·  '));
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setFillColor(...VERDE); doc.rect(0, 0, W, 20, 'F');
      doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.text(limpiar(cfg.marca || 'FG Agro'), M, 9.5);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5);
      const tt = doc.splitTextToSize(limpiar(model.titulo), W - 2 * M - 60)[0];
      doc.text(tt, M, 15.5);
      doc.setFontSize(8.5); doc.text('Emitido el ' + fF(cfg.hoy), W - M, 9.5, { align: 'right' });
      if (cfg.subMarca) doc.text(limpiar(cfg.subMarca), W - M, 15.5, { align: 'right' });
      doc.setDrawColor(...LINEA); doc.setLineWidth(0.3); doc.line(M, H - 11, W - M, H - 11);
      doc.setFontSize(8); doc.setTextColor(...GRIS);
      if (contacto) doc.text(contacto, M, H - 6.5);
      doc.text('Página ' + i + ' de ' + n, W - M, H - 6.5, { align: 'right' });
    }
    return { blob: doc.output('blob'), paginas: n };
  }

  /* ---------- Excel ---------- */
  const serial = (f) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f || '')); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000) + 25569 : f; };
  function excel(model) {
    const X = root.XLSX;
    const wb = X.utils.book_new();
    for (const h of model.excel) {
      const filas = [h.cab, ...h.filas.map((f) => f.map((v, i) => ((h.fechas || []).includes(i) && v ? serial(v) : v)))];
      const ws = X.utils.aoa_to_sheet(filas);
      for (let r = 1; r < filas.length; r++) {
        filas[r].forEach((v, c) => {
          const cell = ws[X.utils.encode_cell({ r, c })]; if (!cell || typeof cell.v !== 'number') return;
          if ((h.fechas || []).includes(c)) cell.z = 'dd/mm/yyyy';
          else if ((h.euros || []).includes(c)) cell.z = '#,##0.00';
          else if (h.num && h.num[c]) cell.z = h.num[c];
        });
      }
      ws['!cols'] = (h.anchos || h.cab.map(() => 16)).map((w) => ({ wch: w }));
      if (filas.length > 1) ws['!autofilter'] = { ref: ws['!ref'] };
      X.utils.book_append_sheet(wb, ws, h.hoja.slice(0, 31));
    }
    const datos = X.write(wb, { bookType: 'xlsx', type: 'array' });
    return new Blob([datos], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  const api = { TIPOS, construir, pdf, excel, limpiar, slug, periodoTxt, mesesTxt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.INF = api;
})(typeof window !== 'undefined' ? window : globalThis);
