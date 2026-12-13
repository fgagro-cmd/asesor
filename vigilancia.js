'use strict';
/* Vigilancia de plagas · Asesor (2.1.0).
   Protocolo base (cuándo empezar a mirar cada plaga, cómo y con qué umbral) + los cambios que se hagan en la app
   (state.vigilancia). Los meses de inicio son una propuesta: se corrigen en Resumen → Protocolo. */
(function (root) {
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const GRUPOS = {
    citricos: { nombre: 'Cítricos', re: /limon|naranj|sanguinel|pomel|mandarin|clement|citric/ },
    almendro: { nombre: 'Almendro', re: /almendr/ },
    hueso: { nombre: 'Hueso', re: /albaricoq|melocot|nectarin|paraguay|ciruel|cerez/ },
    olivo: { nombre: 'Olivo', re: /oliv/ },
  };
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const C = 'Guía MAPA cítricos', H = 'Guía MAPA hueso', R = 'RAIF almendro (Andalucía)', P = 'Pendiente de contrastar';
  const B10 = '10 brotes/árbol';
  // [id, grupo, plaga, mes inicio, mes fin, cómo, umbral, fuente, nombres en las visitas, solo en cultivos, menos en cultivos]
  const FILAS = [
    ['c-piojo-blanco', 'citricos', 'Piojo blanco', 3, 12, '10 frutos × 25 árboles, mensual', '> 2 % frutos con más de 3 escudos', C, 'piojo(?!.*rojo)'],
    ['c-pulgones', 'citricos', 'Pulgones', 3, 6, '4 brotes × 25 árboles', '> 30 % brotes y menos del 50 % de ellos con enemigos naturales', C, 'pulgon'],
    ['c-maravillas', 'citricos', 'Ácaro de las maravillas', 3, 4, '4 ramas × 25 árboles', '25 % ramas deformadas o 50 % yemas con ácaro', C, 'maravillas'],
    ['c-maravillas-oto', 'citricos', 'Ácaro de las maravillas (otoño)', 9, 10, '4 ramas × 25 árboles', '25 % ramas deformadas o 50 % yemas con ácaro', C, 'maravillas'],
    ['c-caracoles', 'citricos', 'Caracoles', 3, 11, 'Tablas de 30 × 25 cm bajo la copa', 'Sin umbral; actuar si hubo daños', C, 'caracol'],
    ['c-piojo-rojo', 'citricos', 'Piojo rojo', 3, 12, 'En cosecha, anotar % de fruta con piojo. Marzo: placas con feromona; formas sensibles unos 300 grados-día tras el pico de machos. Desde julio: 10 frutos × 25 árboles', 'Si ≥ 2 % de fruta afectada la campaña anterior: tratar la 1ª generación en el máximo de formas sensibles', C, 'piojo(?!.*blanco)'],
    ['c-scirtothrips', 'citricos', 'Scirtothrips dorsalis', 4, 10, 'Trampas amarillas; vigilancia obligatoria en la Región', 'Sin umbral en la orden', 'BORM 2025', 'scirtothrips'],
    ['c-trips', 'citricos', 'Trips', 4, 5, '5 frutitos × 20 árboles, semanal 5 semanas tras floración', '5-10 % frutos con larvas', C, 'trips|pezothrips'],
    ['c-mosca-blanca', 'citricos', 'Mosca blanca', 4, 10, '4 brotes × 25 árboles', '> 25 % brotes y parasitismo < 50 %', C, 'mosca blanca'],
    ['c-minador', 'citricos', 'Minador', 6, 9, '100 brotes tiernos', '10-30 % brotes, solo plantones e injertos', C, 'minador'],
    ['c-arana', 'citricos', 'Araña roja', 6, 9, 'Aro de 56 cm, semanal o quincenal, desde julio', '> 54 % aros y > 22 % hojas sintomáticas ocupadas', C, 'arana'],
    ['c-cotonet', 'citricos', 'Cotonet', 6, 9, '10 frutos × 20 árboles, desde julio', '> 20 % frutos infestados', C, 'cotonet'],
    ['c-oriental', 'citricos', 'Ácaro oriental', 7, 10, '4 hojas × 25 árboles', '> 20 % hojas (ago-oct); > 80 % resto del año', C, 'acaro oriental'],
    ['c-ceratitis', 'citricos', 'Ceratitis', 8, 12, 'Trampas a mediados de agosto, revisión semanal; desde envero, 10 frutos × 20 árboles', '2 moscas/trampa/día antes de envero; 0,5 después, o fruta picada', C, 'ceratit|mosca de la fruta|^mosca$', '', 'naranj|sanguinel'],
    ['c-ceratitis-naranjo', 'citricos', 'Ceratitis en naranjo (ojo a Sanguinelli)', 8, 3, 'Trampas en agosto; semanal en septiembre y octubre y buscar fruta picada. Desde febrero, reforzar cuando pasen de 14 ºC (propuesta)', '2 moscas/trampa/día antes de envero; 0,5 desde el envero, o fruta picada', C, 'ceratit|mosca de la fruta|^mosca$', 'naranj|sanguinel'],
    ['c-aguado', 'citricos', 'Aguado', 9, 2, 'Lluvias y encharcamiento', 'Preventivo, sin umbral', C, 'aguado|phytophthora'],
    ['a-avispilla', 'almendro', 'Avispilla', 12, 4, 'Retirar las almendras afectadas antes de podar, límite 31 de diciembre. Adultos desde mediados de marzo', 'Obligatorio', 'BORM 2025', 'avispilla'],
    ['a-pulgon', 'almendro', 'Pulgón', 1, 6, 'Huevos en invierno; 10 brotes/árbol desde yema hinchada', '> 5 % brotes ocupados', R, 'pulgon'],
    ['a-orugueta', 'almendro', 'Orugueta', 2, 9, B10, 'Presencia de larvas', R, 'orugueta'],
    ['a-monilia', 'almendro', 'Monilia', 2, 6, '10 brotes/árbol; crítico en floración', '≥ 5 % brotes afectados', R, 'monilia'],
    ['a-anarsia', 'almendro', 'Anarsia', 3, 9, '10 brotes/árbol y 2 polilleros', '> 5 adultos/trampa/día, ≥ 3 % brotes o ≥ 1 % frutos', R, 'anarsia'],
    ['a-cribado', 'almendro', 'Cribado', 3, 11, B10, '≥ 5 % hojas con síntomas', R, 'cribado'],
    ['a-cabezudo', 'almendro', 'Gusano cabezudo', 3, 9, 'Observar 20 árboles', 'Presencia de adultos o larvas', R, 'cabezudo'],
    ['a-arana', 'almendro', 'Araña roja', 4, 9, B10, '≥ 5 % brotes atacados', R, 'arana'],
    ['a-mosquito', 'almendro', 'Mosquito verde (árboles de hasta 5 años)', 4, 9, B10, '≥ 5 % brotes atacados', R, 'mosquito'],
    ['a-mancha', 'almendro', 'Mancha ocre', 4, 9, B10, '≥ 5 % brotes con síntomas', R, 'mancha ocre'],
    ['a-roya', 'almendro', 'Roya', 4, 6, B10, '≥ 5 % brotes afectados', R, 'roya'],
    ['a-tigre', 'almendro', 'Tigre del almendro', 6, 9, B10, '≥ 5 % brotes con formas vivas', R, 'tigre'],
    ['h-sanjose', 'hueso', 'Piojo de San José', 12, 2, 'Revisar madera de poda en 50 árboles', 'Presencia', H, 'san jose|^piojo$'],
    ['h-panonychus', 'hueso', 'Araña roja', 1, 8, 'Huevos en 50-100 dardos; después 100 hojas', '> 5 huevos/dardo; > 70 % hojas ocupadas y < 20 % con depredadores', H, 'arana'],
    ['h-pulgon', 'hueso', 'Pulgón verde', 1, 6, 'Huevos en 50 brotes; 100 flores; 200 brotes', '3 % brotes en melocotón; 1 % en nectarina', H, 'pulgon'],
    ['h-lepra', 'hueso', 'Lepra', 1, 5, 'Humedad alta en yemas', 'Preventivo (yema y caída de hoja)', H, 'lepra|abolladura'],
    ['h-trips', 'hueso', 'Trips', 2, 4, '8 flores o cálices/árbol', 'Presencia en flor; 2 % órganos en cáliz', H, 'trips'],
    ['h-monilia', 'hueso', 'Monilia y cribado', 2, 6, 'Visual; vigilar lluvias', 'Preventivo', H, 'monilia|cribado'],
    ['h-anarsia', 'hueso', 'Anarsia', 3, 8, 'Trampa delta, semanal', '25 capturas/trampa/semana o 1 % fruto', H, 'anarsia'],
    ['h-grapholita', 'hueso', 'Grapholita', 3, 8, 'Trampa; 200 brotes y 200 frutos', '25 capturas/semana, 0,5 % fruto o 3 % brotes', H, 'grapholita'],
    ['h-mosquito', 'hueso', 'Mosquito verde', 4, 8, '2 brotes/árbol, semanal', '2-3 ninfas/brote en plantación joven', H, 'mosquito'],
    ['h-ceratitis', 'hueso', 'Ceratitis', 4, 8, 'Trampas, al menos semanal', '1 adulto/trampa/día (alimenticia); 3-5 (sexual)', H, 'ceratit|mosca de la fruta|^mosca$'],
    ['o-prays', 'olivo', 'Prays', 3, 6, 'Trampas y muestreo', P, P, 'prays|polilla'],
    ['o-mosca', 'olivo', 'Mosca del olivo', 6, 11, 'Trampas y fruto picado', P, P, 'mosca(?! (blanca|de la fruta))'],
    ['o-repilo', 'olivo', 'Repilo', 9, 4, 'Hojas; lluvias de otoño y primavera', P, P, 'repilo'],
  ];
  const BASE = FILAS.map((f) => ({ id: f[0], grupo: f[1], plaga: f[2], ini: f[3], fin: f[4], como: f[5], umbral: f[6], fuente: f[7], match: f[8], solo: f[9] || '', menos: f[10] || '', criterio: '', off: false }));

  const esBase = (id) => BASE.some((r) => r.id === id);
  /* Protocolo vigente: el base con los cambios del usuario, más las plagas que haya añadido */
  function protocolo(st) {
    const mias = new Map((st.vigilancia || []).map((x) => [x.id, x]));
    const out = BASE.map((r) => ({ ...r, ...(mias.get(r.id) || {}), cambiada: mias.has(r.id) }));
    for (const x of mias.values()) if (!esBase(x.id)) out.push({ solo: '', criterio: '', off: false, como: '', umbral: '', fuente: 'Propio', match: '', ...x, propia: true });
    return out;
  }
  const enMeses = (ini, fin, m) => (ini <= fin ? m >= ini && m <= fin : m >= ini || m <= fin);
  /* m = 1..12 → 'empieza' | 'activo' | 'prepara' (empieza el mes que viene) | '' */
  function estado(r, m) {
    if (r.off) return '';
    if (m === r.ini) return 'empieza';
    if (enMeses(r.ini, r.fin, m)) return 'activo';
    return (m % 12) + 1 === r.ini ? 'prepara' : '';
  }
  function aplica(r, cultivo) {
    const g = GRUPOS[r.grupo], c = norm(cultivo);
    if (!g || !g.re.test(c)) return false;
    if (r.menos && new RegExp(r.menos).test(c)) return false;
    return !r.solo || new RegExp(r.solo).test(c);
  }
  /* Nombre con el que se anota en la visita */
  const corto = (r) => r.plaga.replace(/\s*\(.*\)$/, '').replace(/ en naranjo$/, '');
  /* ¿El nombre anotado en una visita es esta plaga? */
  function coincide(r, nombre) {
    const n = norm(nombre);
    if (n === norm(r.plaga)) return true;
    return !!r.match && new RegExp(r.match).test(n);
  }
  const haceMeses = (hoy, n) => { const d = new Date(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 1 - n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01'; };
  /* Última vez (en los últimos 15 meses) que se anotó la plaga en esa finca */
  function antecedente(st, finId, r, hoy) {
    const desde = haceMeses(hoy, 15);
    let out = null;
    for (const v of st.visitas || []) {
      if (v.fin !== finId || v.fecha < desde || v.fecha > hoy || (out && v.fecha <= out.fecha)) continue;
      for (const cv of v.cultivos || []) {
        if (!aplica(r, cv.c)) continue;
        const n = Object.keys(cv.plagas || {}).find((p) => cv.plagas[p] && coincide(r, p));
        if (n) out = { fecha: v.fecha, nombre: n, nivel: cv.plagas[n] };
      }
    }
    return out;
  }
  /* Lo que toca vigilar este mes con las fincas a las que afecta. fe = [{ f, c }] */
  function resumen(st, fe, hoy) {
    const m = Number(hoy.slice(5, 7));
    const orden = { empieza: 0, activo: 1, prepara: 2 };
    const out = [];
    for (const r of protocolo(st)) {
      const e = estado(r, m);
      if (!e) continue;
      const fincas = fe.filter((x) => (x.f.cultivos || []).some((c) => aplica(r, c))).map((x) => ({ ...x, ant: antecedente(st, x.f.id, r, hoy) }));
      if (!fincas.length) continue;
      fincas.sort((a, b) => (b.ant ? 1 : 0) - (a.ant ? 1 : 0) || a.c.nombre.localeCompare(b.c.nombre, 'es'));
      out.push({ r, e, fincas, nAnt: fincas.filter((x) => x.ant).length });
    }
    return out.sort((a, b) => orden[a.e] - orden[b.e] || b.nAnt - a.nAnt || a.r.plaga.localeCompare(b.r.plaga, 'es'));
  }
  /* Reglas de un cultivo en una fecha (para la visita) */
  function deCultivo(st, cultivo, fecha) {
    const m = Number(fecha.slice(5, 7));
    return protocolo(st).filter((r) => aplica(r, cultivo)).map((r) => ({ r, e: estado(r, m) })).filter((x) => x.e === 'empieza' || x.e === 'activo');
  }
  /* Plagas con antecedente en una finca que toca vigilar ahora o el mes que viene (ficha del cliente) */
  function avisosFinca(st, f, hoy) {
    const m = Number(hoy.slice(5, 7));
    return protocolo(st).filter((r) => estado(r, m) && (f.cultivos || []).some((c) => aplica(r, c))).map((r) => ({ r, ant: antecedente(st, f.id, r, hoy) })).filter((x) => x.ant);
  }
  const tabla = (st) => ({
    nombre: 'Vigilancia',
    cabecera: ['Cultivo', 'Plaga', 'Mes inicio', 'Mes fin', 'Cómo vigilar', 'Umbral', 'Fuente', 'Mi criterio', 'Activa', 'Id'],
    filas: protocolo(st).map((r) => [GRUPOS[r.grupo] ? GRUPOS[r.grupo].nombre : r.grupo, r.plaga, r.ini, r.fin, r.como, r.umbral, r.fuente, r.criterio || '', r.off ? 'No' : 'Sí', r.id]),
    formatos: [null, null, '0', '0'],
  });

  const api = { GRUPOS, MESES, BASE, esBase, protocolo, estado, aplica, coincide, corto, antecedente, resumen, deCultivo, avisosFinca, tabla };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VG = api;
})(typeof window !== 'undefined' ? window : globalThis);
