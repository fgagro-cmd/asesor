'use strict';
/* 2.7.0 · Cuadernos de campo de los clientes: lógica sin pantalla.
   La verdad está en la hoja «Cuadernos de clientes 2027» (la misma del panel «Cuadernos de campo»). El aparato guarda la última
   lectura (`datos`) y los cambios sin enviar (`cola`); aquí se juntan las dos cosas para que sin conexión se vea lo ya hecho.
   Las filas de Tratamientos tienen las 36 columnas de la hoja, en el mismo orden que las escribe el panel. */
(function (root) {
  const nodo = typeof module !== 'undefined' && module.exports;
  const MX = nodo ? require('./maestros.js') : root.MX, NOM = nodo ? require('./nomenclatura.js') : root.NOM;
  const N = (s) => MX.norm(s);
  const COL = { tid: 0, linea: 1, mid: 2, cliente: 3, fecha: 4, finca: 5, fid: 6, recintos: 7, cultivo: 8, ha: 9, tipo: 10, prob: 11, producto: 12, reg: 13, ma: 14, fito: 15, cant: 16, ud: 17, dosis: 18, caldo: 19, plazo: 20, just: 21, efic: 22, equipo: 23, aplic: 24, obs: 25, receta: 26, dv: 27, estado: 28, registrado: 29, hora: 30, bbch: 31, rev: 32, mot: 33, orig: 34, uso: 35 };
  const COLS = 36, DESDE = '2027-01-01';
  const vacio = () => ({ datos: null, cola: [], choques: [], lastPull: null, lastError: '', viejo: false });
  const red = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
  const numero = (v) => (typeof v === 'number' ? v : NaN);
  const D = (cu) => cu.datos || { cuadernos: [], trats: [], recetas: [], parcelas: [], personal: [] };

  /* Clientes con cuaderno: Map ID del maestro → { nombre, desde, activo } */
  function cuadernos(cu) {
    const m = new Map();
    for (const r of D(cu).cuadernos) m.set(String(r[0]), { nombre: r[1], desde: String(r[2] || '') || DESDE, activo: r[3] !== 'No' });
    for (const o of cu.cola) if (o.k === 'cli') { const x = m.get(o.mid); if (x) x.activo = o.activo; else if (o.activo) m.set(o.mid, { nombre: o.nombre, desde: o.desde, activo: true }); }
    return m;
  }
  const lleva = (cu, mid) => { const x = mid && cuadernos(cu).get(mid); return !!(x && x.activo); };
  /* Receta → 'ok' (cerrada), 'no' (descartada) */
  function cierres(cu) {
    const m = new Map(D(cu).recetas.map((r) => [String(r[0]), String(r[2])]));
    for (const o of cu.cola) {
      if (o.k === 'rec' && !m.has(o.rid)) m.set(o.rid, o.est);
      if (o.k === 'recuperar' && m.get(o.rid) === 'no') m.delete(o.rid);
      if (o.k === 'trat' && o.cerrar && !m.has(o.rid)) m.set(o.rid, 'ok');
    }
    return m;
  }
  /* Tratamientos confirmados (sin los anulados), con lo que aún no se ha enviado */
  function tratamientos(cu) {
    const m = new Map(), mete = (r, sin) => {
      const id = String(r[COL.tid]); if (r[COL.estado] === 'Anulado') return;
      if (!m.has(id)) m.set(id, { id, mid: String(r[COL.mid]), fecha: String(r[COL.fecha]), finca: String(r[COL.finca]), recintos: String(r[COL.recintos]), cultivo: String(r[COL.cultivo]), ha: numero(r[COL.ha]), caldo: numero(r[COL.caldo]), equipo: String(r[COL.equipo]), aplic: String(r[COL.aplic]), receta: String(r[COL.receta]), sin, prods: [] });
      m.get(id).prods.push({ nombre: String(r[COL.producto]), reg: String(r[COL.reg]), ma: String(r[COL.ma]), fito: r[COL.fito] !== 'No', orig: String(r[COL.orig]) });
    };
    for (const r of D(cu).trats) mete(r, false);
    const ya = new Set(m.keys());
    for (const o of cu.cola) if (o.k === 'trat' && !ya.has(o.tid)) for (const r of o.filas) mete(r, true);
    return [...m.values()].sort((a, b) => b.fecha.localeCompare(a.fecha));
  }
  const midDe = (st, t) => { const c = st.clientes.find((x) => x.id === t.cli); return (c && c.mid) || ''; };
  /* Recetas de clientes con cuaderno. est: undefined = por confirmar; 'no' = descartadas */
  function recetas(st, cu, est) {
    if (!cu.datos) return [];
    const cs = cuadernos(cu), ci = cierres(cu);
    return st.trat.filter((t) => { const c = cs.get(midDe(st, t)); return c && c.activo && (t.fecha || '') >= c.desde && ci.get(t.id) === est; }).sort((a, b) => a.fecha.localeCompare(b.fecha));
  }
  const porConfirmar = (st, cu) => recetas(st, cu, undefined), descartadas = (st, cu) => recetas(st, cu, 'no');
  const hechos = (cu, rid) => tratamientos(cu).filter((t) => t.receta === rid);

  /* Superficie y recintos: los de sus parcelas (finca y cultivo); si no tiene, los de la última vez; si no, la superficie del maestro */
  function sitio(cu, mid, finca, cultivo, haMaestro) {
    const ps = D(cu).parcelas.filter((r) => String(r[0]) === mid && r[12] !== 'Anulado' && r[3] && N(r[2]) === N(finca));
    const cs = [...new Set(ps.map((r) => String(r[4])).filter(Boolean))], ys = cultivo ? ps.filter((r) => NOM.mismo('cultivo', String(r[4]), cultivo)) : cs.length < 2 ? ps : [];
    if (ys.length) return { ha: red(ys.reduce((s, r) => s + (numero(r[6]) || 0), 0)), recintos: [...new Set(ys.map((r) => String(r[3])))].join(', '), cultivo: cultivo || cs[0] || '', de: 'sus parcelas' };
    const t = tratamientos(cu).find((x) => x.mid === mid && N(x.finca) === N(finca) && (!cultivo || NOM.mismo('cultivo', x.cultivo, cultivo)));
    if (t) return { ha: t.ha, recintos: t.recintos, cultivo: cultivo || t.cultivo, de: 'la última vez' };
    return { ha: haMaestro > 0 ? haMaestro : NaN, recintos: '', cultivo: cultivo || '', de: haMaestro > 0 ? 'el maestro de fincas' : '' };
  }
  const fincasParc = (cu, mid) => [...new Set(D(cu).parcelas.filter((r) => String(r[0]) === mid && r[12] !== 'Anulado').map((r) => String(r[2])).filter(Boolean))];
  /* Aplicador o equipo: el de la última vez con ese cliente; si no hay, el único dado de alta */
  function personas(cu, mid, tipo) {
    const k = tipo === 'Aplicador' ? 'aplic' : 'equipo', alta = D(cu).personal.filter((r) => String(r[0]) === mid && r[1] === tipo && r[2]).map((r) => String(r[2])), ts = tratamientos(cu).filter((t) => t.mid === mid && t[k]);
    return { lista: [...new Set([...alta, ...ts.map((t) => t[k])])], ultimo: ts.length ? ts[0][k] : alta.length === 1 ? alta[0] : '' };
  }
  /* Producto con el que se confirmó la última vez ese nombre */
  function ficha(cu, mid, nombre) {
    const k = N(nombre), ts = tratamientos(cu);
    for (const xs of [ts.filter((t) => t.mid === mid), ts.filter((t) => t.mid !== mid)]) for (const t of xs) for (const p of t.prods) if ((N(p.nombre) === k || (p.orig && N(p.orig) === k)) && (p.reg || !p.fito)) return p;
    return null;
  }
  /* Dosis por 1000 L y caldo total → cantidad en L o kg */
  function cantidad(caldo, dosis, ud) { const k = N(ud), n = caldo / 1000 * dosis / (k === 'g' || k === 'ml' ? 1000 : 1); return caldo > 0 && dosis > 0 ? red(n) : NaN; }
  const unidadStock = (ud) => (['g', 'kg'].includes(N(ud)) ? 'kg' : 'L');
  const previos = (cu, mid, finca, cultivo) => tratamientos(cu).filter((t) => t.mid === mid && N(t.finca) === N(finca) && (!t.cultivo || NOM.mismo('cultivo', t.cultivo, cultivo))).flatMap((t) => t.prods.filter((p) => p.reg).map((p) => ({ fecha: t.fecha, reg: p.reg, ma: p.ma, nombre: p.nombre })));

  /* f: tratamiento con los números ya convertidos → filas de la hoja */
  function filas(f, tid, hoy) {
    return f.prods.map((p, i) => [tid, i + 1, f.mid, f.cliente, f.fecha, f.finca, f.fid || '', f.recintos || '', f.cultivo, red(f.ha), f.tipo, f.prob, p.nombre, p.fito ? p.reg || '' : '', p.ma || '', p.fito ? 'Sí' : 'No', red(p.cant), p.ud, red(p.cant / f.ha), f.caldo > 0 ? f.caldo : '', String(f.plazo || ''), 'Prescripción del asesor', '', f.equipo || '', f.aplic || '', f.obs || '', f.rid, p.dv || '', 'Registrado', hoy, '', '', p.fito ? p.rev || '' : '', p.fito ? p.mot || '' : '', p.orig || '', p.fito ? p.uso || '' : '']);
  }
  /* Respuesta del script: quita de la cola lo aceptado y aparta lo que ya estaba confirmado en otro sitio */
  function recibir(cu, r, enviados) {
    const n = { ...cu, datos: r.datos, viejo: false, lastError: '', cola: [], choques: [...cu.choques] }, res = new Map((r.res || []).map((x) => [x.id, x]));
    for (const o of cu.cola) {
      const x = enviados.has(o.id) ? res.get(o.id) : null;
      if (!x) n.cola.push(o); else if (x.conflicto) n.choques.push({ ...o, conflicto: x.conflicto }); else if (!x.ok) { n.cola.push(o); n.lastError = x.error || 'No se pudo guardar un cambio'; }
    }
    return n;
  }
  /* Casilla: si ya había un cambio de ese cliente sin enviar, se sustituye */
  function ponCliente(cu, mid, nombre, activo, desde, id) {
    return { ...cu, cola: [...cu.cola.filter((o) => !(o.k === 'cli' && o.mid === mid)), { id, k: 'cli', mid, nombre, activo, desde: desde || DESDE }] };
  }

  const api = { COL, COLS, DESDE, vacio, cuadernos, lleva, cierres, tratamientos, porConfirmar, descartadas, hechos, midDe, sitio, fincasParc, personas, ficha, cantidad, unidadStock, previos, filas, recibir, ponCliente };
  if (nodo) module.exports = api; else root.CU = api;
})(typeof window !== 'undefined' ? window : globalThis);
