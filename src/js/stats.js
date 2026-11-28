/* ══════════════════════════════════════════════
   Funciones estadísticas puras (sin librerías).
   t de Student para muestras relacionadas y
   valor p vía función beta incompleta regularizada
   (continued fraction — Abramowitz & Stegun 26.5.8).
══════════════════════════════════════════════ */

export function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

// Desviación estándar muestral (denominador n-1)
export function stdDev(arr) {
  const n = arr.length;
  if (n < 2) return 0;
  const m = mean(arr);
  const varianza = arr.reduce((acc, v) => acc + (v - m) ** 2, 0) / (n - 1);
  return Math.sqrt(varianza);
}

/* ── ln Γ(x) — Lanczos (Abramowitz & Stegun 6.1) ── */
function gammln(xx) {
  const cof = [
    76.18009172947146, -86.50532032941677, 24.01409824083091,
    -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let x = xx, y = xx;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) { y += 1; ser += cof[j] / y; }
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}

/* ── Fracción continua para la función beta incompleta (A&S 26.5.8) ── */
function betacf(a, b, x) {
  const MAXIT = 200, EPS = 3e-7, FPMIN = 1e-30;
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1;
  let d = 1 - qab * x / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

// Función beta incompleta regularizada I_x(a,b)
function betai(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    gammln(a + b) - gammln(a) - gammln(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) return bt * betacf(a, b, x) / a;
  return 1 - bt * betacf(b, a, 1 - x) / b;
}

// P(|T| > |t|) — valor p de dos colas para t con df grados de libertad
function tDistTwoTailedP(t, df) {
  if (!isFinite(t)) return 0;
  const x = df / (df + t * t);
  return betai(df / 2, 0.5, x);
}

/* ── Prueba t para muestras relacionadas ──
   o1, o2: vectores emparejados (mismo participante).
   Δ = o2 - o1. H₁ direccional: μ(o2) > μ(o1) → p de una cola.
*/
export function pairedTTest(o1, o2) {
  const n = o1.length;
  const deltas = o1.map((v, i) => o2[i] - v);
  const md = mean(deltas);
  const sd = stdDev(deltas);
  const df = n - 1;

  let t, pTwo;
  if (sd === 0) {
    t = md === 0 ? 0 : (md > 0 ? Infinity : -Infinity);
    pTwo = md === 0 ? 1 : 0;
  } else {
    t = md / (sd / Math.sqrt(n));
    pTwo = tDistTwoTailedP(t, df);
  }
  // Una cola (H₁: mejora). Si t>0 la mitad del área; si t≤0, complemento.
  const pOne = t > 0 ? pTwo / 2 : 1 - pTwo / 2;

  return { t, df, n, md, sd, pTwo, pOne };
}

/* ══════════════════════════════════════════════
   Pruebas adicionales (sin dependencias).
   Se agregan sin modificar lo anterior.
══════════════════════════════════════════════ */

/* ── Distribución normal ── */

// erfc con serie para |x|<3 y fracción continua para colas (precisión ~1e-12)
function erfc(x) {
  const ax = Math.abs(x);
  let r;
  if (ax < 3) {
    let term = ax, sum = ax;
    for (let n = 1; n < 200; n++) {
      term *= -ax * ax / n;
      const add = term / (2 * n + 1);
      sum += add;
      if (Math.abs(add) < 1e-17) break;
    }
    r = 1 - 2 / Math.sqrt(Math.PI) * sum;
  } else {
    // erfc(x) = exp(-x²)/(x√π) · 1/(1+ 1/(2x²)/(1+2/(2x²)/(1+...)))  (Lentz)
    let f = ax, C = ax, D = 0;
    for (let k = 1; k < 300; k++) {
      const a = k / 2;
      D = ax + a * D; D = D === 0 ? 1e-300 : 1 / D;
      C = ax + a / C; if (C === 0) C = 1e-300;
      const delta = C * D; f *= delta;
      if (Math.abs(delta - 1) < 1e-15) break;
    }
    r = Math.exp(-ax * ax) / (f * Math.sqrt(Math.PI));
  }
  return x >= 0 ? r : 2 - r;
}

// P(Z ≤ z)
export function normCdf(z) { return 0.5 * erfc(-z / Math.SQRT2); }
// P(Z > z) — cola superior con buena precisión
export function normSf(z) { return 0.5 * erfc(z / Math.SQRT2); }

// Cuantil de la normal estándar (Acklam + un paso de refinamiento)
export function normPpf(p) {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const plow = 0.02425;
  let x;
  if (p < plow) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p > 1 - plow) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
         ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else {
    const q = p - 0.5, r = q * q;
    x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
        (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  // refinamiento (Halley)
  const e = normCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
  return x - u / (1 + x * u / 2);
}

/* ── Cuantil t (para el IC): inversión por bisección del p de dos colas ── */
export function tCritico(df, confianza = 0.95) {
  const alfa = 1 - confianza;
  let lo = 0, hi = 1000;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    // tDistTwoTailedP decrece con t: si p(mid) > alfa, hay que subir t
    if (tDistTwoTailedP(mid, df) > alfa) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/* ── Intervalo de confianza de la media (t de Student) ── */
export function ciMedia(arr, confianza = 0.95) {
  const n = arr.length;
  if (n < 2) return null;
  const m = mean(arr), se = stdDev(arr) / Math.sqrt(n);
  const tc = tCritico(n - 1, confianza);
  return { media: m, inf: m - tc * se, sup: m + tc * se, tc, df: n - 1 };
}

/* ── Shapiro-Wilk (Royston 1995, algoritmo AS R94; n entre 3 y 5000) ── */
function poly(cc, x) {
  let ret = cc[0];
  if (cc.length > 1) {
    let p = x * cc[cc.length - 1];
    for (let j = cc.length - 2; j > 0; j--) p = (p + cc[j]) * x;
    ret += p;
  }
  return ret;
}

export function shapiroWilk(datos) {
  const n = datos.length;
  if (n < 3 || n > 5000) return null;
  const x = [...datos].sort((p, q) => p - q);
  const range = x[n - 1] - x[0];
  if (range < 1e-19) return null;                 // datos constantes: W no definido

  const nn2 = Math.floor(n / 2);
  const a = new Array(nn2 + 1).fill(0);           // 1-based
  const g = [-2.273, 0.459];
  const c1 = [0, 0.221157, -0.147981, -2.07119, 4.434685, -2.706056];
  const c2 = [0, 0.042981, -0.293762, -1.752461, 5.682633, -3.582633];
  const c3 = [0.544, -0.39978, 0.025054, -6.714e-4];
  const c4 = [1.3822, -0.77857, 0.062767, -0.0020322];
  const c5 = [-1.5861, -0.31082, -0.083751, 0.0038915];
  const c6 = [-0.4803, -0.082676, 0.0030302];
  const an = n;

  if (n === 3) {
    a[1] = Math.SQRT1_2;
  } else {
    const an25 = an + 0.25;
    let summ2 = 0;
    for (let i = 1; i <= nn2; i++) {
      a[i] = normPpf((i - 0.375) / an25);
      summ2 += a[i] * a[i];
    }
    summ2 *= 2;
    const ssumm2 = Math.sqrt(summ2);
    const rsn = 1 / Math.sqrt(an);
    const a1 = poly(c1, rsn) - a[1] / ssumm2;
    let i1, fac;
    if (n > 5) {
      i1 = 3;
      const a2 = -a[2] / ssumm2 + poly(c2, rsn);
      fac = Math.sqrt((summ2 - 2 * a[1] * a[1] - 2 * a[2] * a[2]) /
                      (1 - 2 * a1 * a1 - 2 * a2 * a2));
      a[2] = a2;
    } else {
      i1 = 2;
      fac = Math.sqrt((summ2 - 2 * a[1] * a[1]) / (1 - 2 * a1 * a1));
    }
    a[1] = a1;
    for (let i = i1; i <= nn2; i++) a[i] /= -fac;
  }

  // Coeficientes antisimétricos completos (el menor dato lleva signo negativo)
  const coef = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const j = n - 1 - i;
    if (i < j) coef[i] = -a[i + 1];
    else if (i > j) coef[i] = a[j + 1];
  }
  const sx = x.reduce((s, v) => s + v / range, 0) / n;
  const sa = coef.reduce((s, v) => s + v, 0) / n;
  let ssa = 0, ssx = 0, sax = 0;
  for (let i = 0; i < n; i++) {
    const asa = coef[i] - sa, xsx = x[i] / range - sx;
    ssa += asa * asa; ssx += xsx * xsx; sax += asa * xsx;
  }
  const ssassx = Math.sqrt(ssa * ssx);
  const w1 = (ssassx - sax) * (ssassx + sax) / (ssa * ssx);   // 1 − W
  const W = 1 - w1;

  let p;
  if (n === 3) {
    const pi6 = 1.90985931710274, stqr = 1.04719755119660;
    p = Math.max(0, pi6 * (Math.asin(Math.sqrt(W)) - stqr));
  } else {
    let y = Math.log(w1), m, s;
    const xx = Math.log(an);
    if (n <= 11) {
      const gamma = poly(g, an);
      if (y >= gamma) return { W, p: 1e-99, n };
      y = -Math.log(gamma - y);
      m = poly(c3, an);
      s = Math.exp(poly(c4, an));
    } else {
      m = poly(c5, xx);
      s = Math.exp(poly(c6, xx));
    }
    p = normSf((y - m) / s);
  }
  return { W, p, n };
}

/* ── Wilcoxon de rangos con signo (zero_method "wilcox") ──
   Aproximación normal con corrección por empates y por continuidad.
   Devuelve W⁺, W⁻, n (pares con Δ≠0), Z y p (una cola: μO₂ > μO₁; dos colas). */
export function wilcoxonSigned(deltas) {
  const d = deltas.filter(v => v !== 0);
  const n = d.length;
  if (n === 0) return null;

  // Rangos promedio de |Δ|
  const idx = d.map((v, i) => i).sort((i, j) => Math.abs(d[i]) - Math.abs(d[j]));
  const rangos = new Array(n);
  const grupos = [];                               // tamaños de cada grupo de empates
  for (let i = 0; i < n;) {
    let j = i;
    while (j + 1 < n && Math.abs(d[idx[j + 1]]) === Math.abs(d[idx[i]])) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) rangos[idx[k]] = r;
    grupos.push(j - i + 1);
    i = j + 1;
  }
  let wPlus = 0, wMinus = 0;
  d.forEach((v, i) => { if (v > 0) wPlus += rangos[i]; else wMinus += rangos[i]; });

  const mn = n * (n + 1) / 4;
  let varBase = n * (n + 1) * (2 * n + 1);
  grupos.forEach(t => { if (t > 1) varBase -= 0.5 * t * (t * t - 1); });
  const se = Math.sqrt(varBase / 24);
  const dif = wPlus - mn;
  // Una cola (H₁: W⁺ grande): P(W⁺ ≥ w) ≈ 1 − Φ((w − 0.5 − μ)/σ), siempre −0.5
  const zOne = se === 0 ? 0 : (dif - 0.5) / se;
  // Dos colas: la corrección acerca la diferencia a 0
  const zTwo = se === 0 ? 0 : (dif - 0.5 * Math.sign(dif)) / se;

  return {
    wPlus, wMinus, n, se,
    zOne, zTwo, z: zTwo,                           // z = Z de dos colas (para el tamaño del efecto r)
    pOne: Math.min(1, normSf(zOne)),               // H₁: μO₂ > μO₁
    pTwo: Math.min(1, 2 * normSf(Math.abs(zTwo))),
  };
}
