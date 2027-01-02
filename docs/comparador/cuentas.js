// Las cuentas del comparador. No toca la pantalla, así se pueden probar solas.
// Precios y promos salen de ../js/calc.js (el Radar); acá se suma lo que es propio
// de tener dos tiendas: la promo "Llevando 2 a $X c/u", los envíos y el reparto.
import { promoUnitaria, totalPor, medida, linkCarrito, CARREFOUR, TOPE_URL } from "../js/calc.js";

export const DIA = "https://diaonline.supermercadosdia.com.ar";
export const TIENDAS = { c: { nombre: "Carrefour", base: CARREFOUR }, d: { nombre: "Día", base: DIA } };

// "1490", "1.490" y "1.490,50" → número
function pesos(s) {
  s = s.replace(/[.,]+$/, "");
  return parseFloat(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/\.(?=\d{3}\b)/g, ""));
}
export function promoFija(p) {
  let mejor = null;
  for (const t of p.promos || []) {
    const m = t.match(/\bllev\w*\s*(\d)\s*a\s*\$\s*([\d.,]+)\s*c\/u/i);
    if (!m) continue;
    const unidades = +m[1], unitario = pesos(m[2]);
    if (unidades > 1 && unitario > 0 && unitario < p.precio && (!mejor || unitario < mejor.unitario))
      mejor = { unidades, unitario, total: unidades * unitario };
  }
  return mejor;
}
// La mejor promo de varias unidades, sea del tipo que sea.
export function promoDe(p) {
  const a = promoUnitaria(p), b = promoFija(p);
  return a && b ? (a.unitario <= b.unitario ? a : b) : a || b;
}
export const unitario = p => { const x = promoDe(p); return x ? x.unitario : p.precio; };
// Lo que se paga de verdad por `cant` unidades (la promo sólo en grupos completos).
export function total(p, cant) {
  const f = promoFija(p), base = totalPor(p, cant);
  if (!f) return base;
  return Math.min(base, Math.floor(cant / f.unidades) * f.total + (cant % f.unidades) * p.precio);
}
export const hay = p => !!(p && p.disponible && p.precio);

// Tamaño de d sobre el de c. Con el mismo código de barras es siempre 1.
function proporcion(f) {
  if (f.c.ean === f.d.ean) return 1;
  const a = medida(f.c.nombre), b = medida(f.d.nombre);
  return a && b && a.tipo === b.tipo && a.cant > 0 ? b.cant / a.cant : 1;
}
// ¿Dónde conviene? Con `cant`, para esa cantidad; sin `cant`, aprovechando la promo.
export function duelo(f, cant) {
  const c = hay(f.c), d = hay(f.d);
  if (!c || !d) return { gana: c ? "c" : d ? "d" : null, unica: true, dif: 0, pct: 0 };
  const k = proporcion(f);
  const pc = cant ? total(f.c, cant) : unitario(f.c);
  const pd = (cant ? total(f.d, cant) : unitario(f.d)) / k;
  const caro = Math.max(pc, pd), dif = Math.abs(pc - pd);
  // Menos de medio por ciento (a veces es $1) no es una diferencia.
  return { gana: dif / caro < 0.005 ? null : pc < pd ? "c" : "d", unica: false, dif,
           pct: Math.round(dif / caro * 100), distinto: Math.abs(k - 1) > 0.02 };
}

// ---- Envíos: {costo, gratis, minimo}; null = sin cargar
export function envio(cfg, subtotal) {
  if (!subtotal || !cfg || cfg.costo == null) return 0;
  return cfg.gratis != null && subtotal >= cfg.gratis ? 0 : cfg.costo;
}
// Una forma de hacer la compra. modo: "c" | "d" | "reparto"
export function plan(items, modo, envios) {
  const por = { c: [], d: [] }, faltan = [];
  for (const x of items) {
    let t = modo;
    if (modo === "reparto") t = x.tienda && hay(x[x.tienda]) ? x.tienda : duelo(x, x.cant).gana || (hay(x.c) ? "c" : "d");
    if (hay(x[t])) por[t].push(x); else faltan.push(x);
  }
  const r = { modo, por, faltan, sub: {}, env: {}, bajoMinimo: [] };
  for (const t of ["c", "d"]) {
    r.sub[t] = por[t].reduce((s, x) => s + total(x[t], x.cant), 0);
    r.env[t] = envio(envios[t], r.sub[t]);
    const min = envios[t] && envios[t].minimo;
    if (r.sub[t] && min && r.sub[t] < min) r.bajoMinimo.push(t);
  }
  r.total = r.sub.c + r.sub.d + r.env.c + r.env.d;
  return r;
}
// Las tres formas y cuál conviene (sólo compiten las que traen todo y llegan al mínimo).
export function opciones(items, envios) {
  const lista = ["reparto", "c", "d"].map(m => plan(items, m, envios));
  // A igual precio, un solo pedido es menos lío que dos.
  const pedidos = o => (o.por.c.length ? 1 : 0) + (o.por.d.length ? 1 : 0);
  const validas = lista.filter(o => !o.faltan.length && !o.bajoMinimo.length && o.total > 0)
    .sort((a, b) => a.total - b.total || pedidos(a) - pedidos(b));
  return { lista, mejor: validas[0] || null };
}

// ---- Carrito: un link por tienda; si es muy largo se parte solo
export function links(t, items) {
  const link = l => linkCarrito(l.map(x => ({ sku: x[t].sku, vendedor: x[t].vendedor, cant: x.cant })))
    .replace(CARREFOUR, TIENDAS[t].base);
  const tandas = [];
  for (const x of items) {
    const u = tandas[tandas.length - 1];
    if (u && link([...u, x]).length <= TOPE_URL) u.push(x); else tandas.push([x]);
  }
  return tandas.map(link);
}
