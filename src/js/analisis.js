/* Análisis estadístico ampliado del panel (solo lectura, sin Firebase ni DOM).
   Recibe los registros ya filtrados por admin-ui (primera sesión por participante,
   con pre-test y post-test numéricos) y devuelve todo lo que la vista necesita.
   Al ser puro se puede probar aparte (ver validación contra scipy). */
import {
  mean, stdDev, pairedTTest, shapiroWilk, wilcoxonSigned, ciMedia,
} from './stats.js';

const LETRAS = ['A', 'B', 'C', 'D'];
const ALFA = 0.05;

const GENERO = { M: 'Masculino', F: 'Femenino', O: 'Prefiero no decir' };
const USO = {
  diario: 'Todos los días',
  varios: 'Varios días a la semana',
  poco: 'Poco, solo para llamadas',
  'casi-no': 'Casi no lo uso',
};
const EXPERIENCIA = {
  'si-cai': 'Sí, y caí en el engaño',
  'si-no-cai': 'Sí, pero me di cuenta a tiempo',
  no: 'No que yo recuerde',
};

const ts = s => (s?.completadoEn?.toMillis ? s.completadoEn.toMillis()
  : s?.completadoEn?.seconds ? s.completadoEn.seconds * 1000
  : (s?.sessionNumber || 0));

const letra = i => (Number.isInteger(i) && i >= 0 && i < LETRAS.length ? LETRAS[i] : '');
const pct = (a, b) => (b ? (a / b) * 100 : null);

export const CSV_ENCABEZADOS = (nPreg = 10) => [
  'codigo', 'edad', 'genero', 'frecuencia_uso_celular', 'experiencia_previa',
  ...Array.from({ length: nPreg }, (_, i) => [`pre_P${i + 1}`, `pre_P${i + 1}_correcta`]).flat(),
  ...Array.from({ length: nPreg }, (_, i) => [`post_P${i + 1}`, `post_P${i + 1}_correcta`]).flat(),
  'puntaje_pre', 'puntaje_post', 'delta', 'puntaje_juego', 'KAB_A1', 'KAB_A2', 'KAB_A3',
];

/**
 * @param participantes  usuarios no admin
 * @param sesiones       todas las sesiones
 * @param validos        [{user, sesion}] analizados (primera sesión, pre y post numéricos)
 * @param A, B           formularios A y B (para constructo y respuesta correcta)
 */
export function analizar({ participantes, sesiones, validos, A, B }) {
  // Código anónimo estable: orden de la primera sesión
  const orden = [...validos].sort((x, y) => ts(x.sesion) - ts(y.sesion));
  const codigo = new Map(orden.map((r, i) => [r.user.uid, `P${String(i + 1).padStart(2, '0')}`]));

  const O1 = validos.map(r => r.sesion.pretest.score);
  const O2 = validos.map(r => r.sesion.posttest.score);
  const deltas = O1.map((v, i) => O2[i] - v);
  const n = deltas.length;

  /* ── Pruebas sobre Δ ── */
  const tt = n >= 2 ? pairedTTest(O1, O2) : null;
  const sw = shapiroWilk(deltas);
  const wx = wilcoxonSigned(deltas);
  const ci = ciMedia(deltas);
  const sd = stdDev(deltas);
  const dz = n >= 2 && sd > 0 ? mean(deltas) / sd : null;
  const rWilcoxon = wx && n > 0 ? wx.z / Math.sqrt(n) : null;     // N = total de pares analizados

  /* ── Efecto techo ── */
  const max = A.length;
  const techo = {
    max,
    pre: { n: O1.filter(v => v === max).length, pct: pct(O1.filter(v => v === max).length, n) },
    post: { n: O2.filter(v => v === max).length, pct: pct(O2.filter(v => v === max).length, n) },
  };

  /* ── Aciertos por constructo (pares A/B) ── */
  const constructos = A.map((qA, i) => {
    const qB = B[i];
    let preOk = 0, preN = 0, postOk = 0, postN = 0;
    validos.forEach(r => {
      const a = r.sesion.pretest?.respuestas?.[`q${i}`];
      const b = r.sesion.posttest?.respuestas?.[`q${i}`];
      if (a !== undefined) { preN++; if (a === qA.correcta) preOk++; }
      if (b !== undefined) { postN++; if (b === qB.correcta) postOk++; }
    });
    const prePct = pct(preOk, preN), postPct = pct(postOk, postN);
    return {
      constructo: qA.constructo, preOk, preN, postOk, postN, prePct, postPct,
      dpp: prePct !== null && postPct !== null ? postPct - prePct : null,
    };
  });

  /* ── Flujo de datos y exclusiones (sin nombres) ── */
  const porUsuario = {};
  sesiones.forEach(s => { (porUsuario[s.userId] ||= []).push(s); });
  const analizados = new Set(validos.map(r => r.user.uid));
  const noAnalizados = participantes
    .filter(u => !analizados.has(u.uid))
    .sort((a, b) => String(a.creadoEn || '').localeCompare(String(b.creadoEn || '')) || String(a.uid).localeCompare(String(b.uid)));
  const codigoExcl = new Map(noAnalizados.map((u, i) => [u.uid, `E${String(i + 1).padStart(2, '0')}`]));

  const excluidos = [];
  noAnalizados.forEach(u => {
    const lista = porUsuario[u.uid] || [];
    excluidos.push({
      codigo: codigoExcl.get(u.uid),
      motivo: lista.length
        ? 'Registro incompleto: pre-test o post-test sin puntaje numérico'
        : 'Sin sesión completada',
    });
  });
  participantes.forEach(u => {
    const lista = (porUsuario[u.uid] || []).sort((a, b) => ts(a) - ts(b));
    lista.slice(1).forEach((_, k) => excluidos.push({
      codigo: codigo.get(u.uid) || codigoExcl.get(u.uid) || '—',
      motivo: `Sesión repetida #${k + 2}: se analiza solo la primera`,
    }));
  });

  // Control: el puntaje guardado debe coincidir con las respuestas recalculadas
  let scoreDistinto = 0;
  validos.forEach(r => {
    const rec = (resp, F) => F.reduce((s, q, i) => s + (resp?.[`q${i}`] === q.correcta ? 1 : 0), 0);
    if (rec(r.sesion.pretest?.respuestas, A) !== r.sesion.pretest.score ||
        rec(r.sesion.posttest?.respuestas, B) !== r.sesion.posttest.score) scoreDistinto++;
  });

  const flujo = {
    registrados: participantes.length,
    analizados: n,
    participantesExcluidos: noAnalizados.length,                 // no completaron la sesión
    sesionesRepetidas: excluidos.length - noAnalizados.length,   // sesiones extra descartadas (se usa solo la primera)
    excluidos,
    scoreDistinto,
  };

  /* ── Conclusión no causal (cada cola se evalúa con α = 0.05) ── */
  const rechazaNormalidad = !!sw && sw.p <= ALFA;
  const usaWilcoxon = rechazaNormalidad && !!wx;
  const prueba = usaWilcoxon ? 'Wilcoxon de rangos con signo' : 'prueba t para muestras relacionadas';
  const pUna = usaWilcoxon ? wx.pOne : (tt ? tt.pOne : null);
  const pDos = usaWilcoxon ? wx.pTwo : (tt ? tt.pTwo : null);
  const estad = usaWilcoxon
    ? `Z = ${wx.zTwo.toFixed(3)}`
    : tt ? `t(${tt.df}) = ${tt.t.toFixed(3)}` : '';
  const sigUna = pUna !== null && pUna < ALFA;
  const sigDos = pDos !== null && pDos < ALFA;
  const pt = p => (p < 0.0001 ? 'p < 0.0001' : `p = ${fmtP(p)}`);
  const pu = pt(pUna), pd = pt(pDos);

  let texto;
  if (pUna === null) {
    texto = 'No hay datos suficientes para contrastar el pre-test con el post-test.';
  } else if (sigUna && sigDos) {
    texto = `Se observó un aumento estadísticamente significativo entre el pre-test y el post-test (${prueba}; ${estad}; ${pu} a una cola y ${pd} a dos colas).`;
  } else if (sigUna) {
    texto = `Se observó un aumento estadísticamente significativo con una cola (${prueba}; ${estad}; ${pu}), pero no con dos colas (${pd}).`;
  } else if (sigDos) {
    // Caso inverso: diferencia significativa en contra de H₁ (el post-test bajó)
    texto = `Se observó una disminución estadísticamente significativa entre el pre-test y el post-test (${prueba}; ${estad}; ${pd} a dos colas), contraria a la hipótesis direccional (${pu} a una cola).`;
  } else {
    texto = `No se observó una diferencia estadísticamente significativa entre el pre-test y el post-test (${prueba}; ${estad}; ${pu} a una cola y ${pd} a dos colas).`;
  }
  const conclusion = {
    significativo: sigUna, sigUna, sigDos, prueba, pUna, pDos, rechazaNormalidad, texto,
    nota: 'Diseño pre-experimental de un solo grupo, sin grupo control: el resultado describe el cambio observado y no establece por sí solo una relación causal.',
  };

  /* ── Filas del CSV anónimo (ordenadas por código) ── */
  const filas = orden.map(r => {
    const u = r.user, s = r.sesion;
    const kab = s.kab?.respuestas ?? s.sus?.respuestas ?? {};
    const fila = {
      codigo: codigo.get(u.uid),
      edad: u.edad ?? '',
      genero: GENERO[u.genero] ?? u.genero ?? '',
      frecuencia_uso_celular: USO[u.uso] ?? u.uso ?? '',
      experiencia_previa: EXPERIENCIA[u.exp] ?? u.exp ?? '',
    };
    A.forEach((q, i) => {
      const a = s.pretest?.respuestas?.[`q${i}`];
      fila[`pre_P${i + 1}`] = letra(a);
      fila[`pre_P${i + 1}_correcta`] = a === undefined ? '' : (a === q.correcta ? 1 : 0);
    });
    B.forEach((q, i) => {
      const b = s.posttest?.respuestas?.[`q${i}`];
      fila[`post_P${i + 1}`] = letra(b);
      fila[`post_P${i + 1}_correcta`] = b === undefined ? '' : (b === q.correcta ? 1 : 0);
    });
    fila.puntaje_pre = s.pretest.score;
    fila.puntaje_post = s.posttest.score;
    fila.delta = s.posttest.score - s.pretest.score;
    fila.puntaje_juego = s.juego?.puntaje_total ?? '';
    fila.KAB_A1 = kab.q0 ?? '';
    fila.KAB_A2 = kab.q1 ?? '';
    fila.KAB_A3 = kab.q2 ?? '';
    return fila;
  });

  return {
    n, deltas, O1, O2,
    ttest: tt, shapiro: sw, wilcoxon: wx, ci, dz, rWilcoxon,
    techo, constructos, flujo, conclusion, filas,
  };
}

function fmtP(p) {
  if (p === null || p === undefined || Number.isNaN(p)) return '—';
  return p < 0.0001 ? '< 0.0001' : p.toFixed(4);
}

export function csvDeFilas(filas, nPreg = 10) {
  const enc = CSV_ENCABEZADOS(nPreg);
  const esc = v => {
    const s = String(v ?? '');
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [enc.join(','), ...filas.map(f => enc.map(h => esc(f[h])).join(','))].join('\n');
}
