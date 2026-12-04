'use strict';
/* Tiempo para tratamientos · Asesor (1.6.0)
   Convierte la previsión horaria de AEMET (por municipio) y el último dato de la estación más cercana en un
   semáforo hora a hora para tratar, con los umbrales de la guía de Francis (viento, temperatura, humedad,
   Delta T y lluvia). Sin DOM: se puede probar fuera del navegador. */
(function (root) {
  // Lugares. AEMET solo da previsión por municipio: Yéchar es pedanía de Mula y usa la de Mula;
  // sus coordenadas sirven para elegir la estación de medición más cercana.
  const LUGARES = [
    { id: 'mula', nombre: 'Mula', municipio: '30029', munNombre: 'Mula', lat: 38.0406, lon: -1.4863 },
    { id: 'yechar', nombre: 'Yéchar', municipio: '30029', munNombre: 'Mula', lat: 38.0732, lon: -1.4437 }
  ];

  // Umbrales de la guía (los mismos que la skill «ventana de tratamiento»)
  const U = {
    viento: { calma: 3, ideal: 12, max: 16 },          // km/h: ideal 3–12 · precaución 12–16 o calma · evitar >16
    temp: { min: 12, ideal: 25, max: 30 },             // °C: ideal 12–25 · precaución <12 o 25–30 · evitar >30
    hr: { min: 50, ideal: 60, alta: 85 },              // %: ideal 60–85 · precaución 50–60 o >85 · evitar <50
    dt: { min: 2, ideal: 8, max: 10 },                 // Delta T: ideal 2–8 · precaución 8–10 · evitar <2 o >10
    prob: { prec: 20, mal: 50 },                       // % de lluvia: precaución 20–50 · evitar >50
    lluvia: 0.1                                        // mm en una hora a partir de los cuales cuenta como lluvia
  };
  const HORAS_LLUVIA = 6; // horas sin lluvia que se exigen después de tratar (se cambia en Ajustes según la etiqueta)
  const NIVELES = ['Buena', 'Con precaución', 'No tratar'];

  const pad = (n) => String(n).padStart(2, '0');
  const isoDia = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const clave = (fecha, h) => fecha + 'T' + pad(h);
  /* Suma horas a una fecha y hora «de reloj» (sin husos: AEMET da la hora oficial de España) */
  function sumarH(fecha, h, n) {
    const [y, m, d] = fecha.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d, h + n));
    return { fecha: t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()), h: t.getUTCHours() };
  }
  function num(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (s === '') return null;
    if (/^ip$/i.test(s)) return 0.05; // «Ip»: inapreciable, menos de 0,1 mm
    const n = parseFloat(s.replace(',', '.'));
    return isFinite(n) ? n : null;
  }

  /* Temperatura de bulbo húmedo (aproximación de Stull, 2011) y Delta T = seco − húmedo */
  function bulboHumedo(T, HR) {
    return T * Math.atan(0.151977 * Math.sqrt(HR + 8.313659)) + Math.atan(T + HR) - Math.atan(HR - 1.676331) +
      0.00391838 * Math.pow(HR, 1.5) * Math.atan(0.023101 * HR) - 4.686035;
  }
  function deltaT(T, HR) {
    if (T == null || HR == null || !isFinite(T) || !isFinite(HR) || HR <= 0) return null;
    return Math.max(0, T - bulboHumedo(T, Math.min(HR, 100)));
  }

  /* Previsión horaria de AEMET → horas ordenadas
     [{ k, fecha, h, temp, hr, viento, dir, racha, prec, ip, prob, cielo }] */
  function horasAemet(pred) {
    const p = Array.isArray(pred) ? pred[0] : pred;
    const dias = (p && p.prediccion && p.prediccion.dia) || [];
    const by = new Map();
    const H = (fecha, per) => {
      const h = parseInt(per, 10);
      if (!(h >= 0 && h <= 23) || String(per).length > 2) return null;
      const k = clave(fecha, h);
      if (!by.has(k)) by.set(k, { k, fecha, h, temp: null, hr: null, viento: null, dir: '', racha: null, prec: null, ip: false, prob: null, cielo: '' });
      return by.get(k);
    };
    const bloques = [];
    for (const d of dias) {
      const fecha = String(d.fecha || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) continue;
      for (const x of d.temperatura || []) { const o = H(fecha, x.periodo); if (o) o.temp = num(x.value); }
      for (const x of d.humedadRelativa || []) { const o = H(fecha, x.periodo); if (o) o.hr = num(x.value); }
      for (const x of d.precipitacion || []) { const o = H(fecha, x.periodo); if (o) { o.prec = num(x.value); o.ip = /^ip$/i.test(String(x.value).trim()); } }
      for (const x of d.estadoCielo || []) { const o = H(fecha, x.periodo); if (o) o.cielo = x.descripcion || ''; }
      for (const x of d.vientoAndRachaMax || []) {
        const o = H(fecha, x.periodo); if (!o) continue;
        if (Array.isArray(x.velocidad)) { o.viento = num(x.velocidad[0]); o.dir = (x.direccion && x.direccion[0]) || ''; }
        else if (x.value != null) o.racha = num(x.value);
      }
      // Probabilidad de lluvia por tramos («0208» = de 02 a 08; «2002» pasa a la madrugada siguiente)
      for (const x of d.probPrecipitacion || []) {
        const per = String(x.periodo || '');
        if (!/^\d{4}$/.test(per)) continue;
        const a = +per.slice(0, 2), b = +per.slice(2, 4);
        const largo = ((b - a + 24) % 24) || 24;
        bloques.push({ fecha, a, largo, v: num(x.value) });
      }
    }
    for (const b of bloques) {
      for (let i = 0; i < b.largo; i++) {
        const t = sumarH(b.fecha, b.a, i), o = by.get(clave(t.fecha, t.h));
        if (o && b.v != null) o.prob = o.prob == null ? b.v : Math.max(o.prob, b.v);
      }
    }
    return [...by.values()].sort((x, y) => (x.k < y.k ? -1 : x.k > y.k ? 1 : 0));
  }

  /* Evalúa unas condiciones. x: { temp, hr, viento, racha, prec, ip }.
     despues: { mm, ip, prob, a } = lo peor de las horas siguientes (a = hora de la primera lluvia). */
  function evaluar(x, despues, horasLluvia) {
    const m = [];
    const add = (nivel, txt) => m.push({ nivel, txt });
    const dt = deltaT(x.temp, x.hr);
    const f = (n) => String(Math.round(n * 10) / 10).replace('.', ',');
    if (x.viento == null) add(1, 'sin dato de viento');
    else if (x.viento > U.viento.max) add(2, `viento ${Math.round(x.viento)} km/h`);
    else if (x.viento > U.viento.ideal) add(1, `viento ${Math.round(x.viento)} km/h: más deriva`);
    else if (x.viento < U.viento.calma) add(1, 'calma: posible inversión');
    if (x.temp != null) {
      if (x.temp > U.temp.max) add(2, `${Math.round(x.temp)} °C`);
      else if (x.temp > U.temp.ideal) add(1, `${Math.round(x.temp)} °C: más evaporación`);
      else if (x.temp < U.temp.min) add(1, `${Math.round(x.temp)} °C: mira la Tª mínima del producto`);
    }
    if (x.hr != null) {
      if (x.hr < U.hr.min) add(2, `humedad ${Math.round(x.hr)} %`);
      else if (x.hr < U.hr.ideal) add(1, `humedad ${Math.round(x.hr)} %`);
      else if (x.hr > U.hr.alta) add(1, `humedad ${Math.round(x.hr)} %: seca despacio`);
    }
    if (dt != null) {
      if (dt < U.dt.min) add(2, `ΔT ${f(dt)}: inversión o gota que no seca`);
      else if (dt > U.dt.max) add(2, `ΔT ${f(dt)}: muy seco`);
      else if (dt > U.dt.ideal) add(1, `ΔT ${f(dt)}`);
    }
    if (x.prec != null && x.prec >= U.lluvia) add(2, 'lloviendo');
    else if (x.ip) add(1, 'llovizna inapreciable');
    if (despues) {
      if (despues.mm >= U.lluvia) add(2, `lluvia a las ${pad(despues.a)}:00 (dentro de ${horasLluvia} h)`);
      else if (despues.ip) add(1, `posible llovizna en las ${horasLluvia} h siguientes`);
      if (despues.prob != null && !(despues.mm >= U.lluvia)) {
        if (despues.prob > U.prob.mal) add(2, `${Math.round(despues.prob)} % de lluvia en las ${horasLluvia} h siguientes`);
        else if (despues.prob >= U.prob.prec) add(1, `${Math.round(despues.prob)} % de lluvia en las ${horasLluvia} h siguientes`);
      }
    }
    const nivel = m.reduce((a, b) => Math.max(a, b.nivel), 0);
    m.sort((a, b) => b.nivel - a.nivel);
    return { nivel, motivos: m, dt };
  }

  /* Lo peor de las horas siguientes a la hora i (lluvia en mm, «Ip» y probabilidad, incluida la propia hora) */
  function lluviaDespues(horas, i, n) {
    const r = { mm: 0, ip: false, prob: null, a: null };
    const base = horas[i];
    for (let j = 0; j <= n; j++) {
      const t = sumarH(base.fecha, base.h, j);
      const o = horas.find((y) => y.fecha === t.fecha && y.h === t.h);
      if (!o) continue;
      if (j > 0 && o.prec != null && o.prec >= U.lluvia && r.a == null) { r.a = o.h; r.mm = o.prec; }
      if (j > 0 && o.ip) r.ip = true;
      if (o.prob != null) r.prob = r.prob == null ? o.prob : Math.max(r.prob, o.prob);
    }
    return r;
  }

  /* Horas evaluadas (solo las que quedan: desde la hora en curso) */
  function evaluarHoras(horas, ahora, horasLluvia = HORAS_LLUVIA) {
    const k0 = clave(isoDia(ahora), ahora.getHours());
    return horas.map((x, i) => ({ ...x, ev: evaluar(x, lluviaDespues(horas, i, horasLluvia), horasLluvia) })).filter((x) => x.k >= k0);
  }

  /* Franjas como las dice Francis: «esta tarde», «esta noche», «mañana noche»…
     Antes de las 6 de la mañana, «esta noche» y «madrugada» son lo que queda hasta las 6 y «mañana» es el día que empieza. */
  function franjas(ahora) {
    const hoy = isoDia(ahora), h = ahora.getHours();
    const madr = h < 6;
    const diaM = madr ? hoy : sumarH(hoy, 0, 24).fecha;
    const F = (id, nombre, fecha, desde, horas) => ({ id, nombre, desde: clave(fecha, desde), hasta: (() => { const t = sumarH(fecha, desde, horas - 1); return clave(t.fecha, t.h); })() });
    return [
      F('ahora', 'Ahora', hoy, h, 4),
      F('tarde', 'Esta tarde', hoy, 15, 6),
      madr ? F('noche', 'Esta noche', hoy, h, 6 - h) : F('noche', 'Esta noche', hoy, 21, 6),
      madr ? F('madrugada', 'Madrugada', hoy, h, 7 - h) : F('madrugada', 'Madrugada', diaM, 0, 7),
      F('manana', 'Mañana', diaM, 7, 14),
      F('mananaNoche', 'Mañana noche', diaM, 21, 6),
      { id: 'todo', nombre: 'Todo', desde: '', hasta: '9999' }
    ];
  }
  const enFranja = (hs, fr) => hs.filter((x) => x.k >= fr.desde && x.k <= fr.hasta);

  /* Mejor ventana: el tramo seguido más largo de horas buenas; si no hay, de horas con precaución */
  function mejorVentana(hs) {
    for (const lim of [0, 1]) {
      let best = null, cur = null;
      hs.forEach((x, i) => {
        const t = i > 0 ? sumarH(hs[i - 1].fecha, hs[i - 1].h, 1) : null;
        const seguida = cur && t && clave(t.fecha, t.h) === x.k;
        if (x.ev.nivel <= lim) {
          if (cur && seguida) { cur.fin = x; cur.n++; } else cur = { ini: x, fin: x, n: 1 };
          if (!best || cur.n > best.n) best = { ...cur };
        } else cur = null;
      });
      if (best) return { ...best, nivel: lim };
    }
    return null;
  }

  /* Último dato de la estación (observación de AEMET: viento en m/s, hora en UTC) */
  function ultimaObs(obs) {
    const L = (obs || []).filter((o) => o && o.fint && o.ta != null);
    if (!L.length) return null;
    L.sort((a, b) => (String(a.fint) < String(b.fint) ? 1 : -1));
    const o = L[0];
    const s = String(o.fint);
    const fecha = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + 'Z');
    const ms = (v) => (v == null || !isFinite(v) ? null : v * 3.6);
    return { fecha, temp: num(o.ta), hr: num(o.hr), viento: ms(num(o.vv)), racha: ms(num(o.vmax)), prec: num(o.prec), ip: false, ubi: o.ubi || '', idema: o.idema || '' };
  }

  const api = { LUGARES, U, HORAS_LLUVIA, NIVELES, deltaT, horasAemet, evaluar, lluviaDespues, evaluarHoras, franjas, enFranja, mejorVentana, ultimaObs, sumarH, isoDia };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TM = api;
})(typeof self !== 'undefined' ? self : this);
