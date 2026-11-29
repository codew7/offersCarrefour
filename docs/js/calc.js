// Cálculos de precio: portados tal cual del verificador (verificador-carrefour.html),
// donde ya están probados. Ver CLAUDE.md: "Precio con la promo de varias unidades",
// "Cuánto rinde" y "Carrito: se marca acá, se manda una sola vez".

export const CARREFOUR = "https://www.carrefour.com.ar";
export const TOPE_URL = 1900;   // pasado esto Carrefour corta la URL y llegan menos artículos

export const ajustes = { tarjeta: false };   // "Contar Tarjeta / Cuenta Digital Carrefour"

const fmt0 = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const fmt2 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function plata(n, dec = false) {
  if (n === null || n === undefined || isNaN(n)) return "—";
  return "$" + (dec ? fmt2 : fmt0).format(n);
}
export function numero(n) {
  return Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 });
}
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const TILDES = /[̀-ͯ]/g;
export function normTxt(s) {
  return String(s ?? "").toLowerCase().normalize("NFD").replace(TILDES, "");
}

// Todo uso de "está en oferta" pasa por acá (el selector de Tarjeta manda).
export function esOferta(p) {
  if (!p) return false;
  if (p.enOferta) return true;
  return ajustes.tarjeta && !!(p.promosTarjeta && p.promosTarjeta.length);
}
export function soloPorTarjeta(p) {
  return !!p && !p.enOferta && ajustes.tarjeta && !!(p.promosTarjeta && p.promosTarjeta.length);
}
export function promosVisibles(p) {
  return (p.promos || []).concat(ajustes.tarjeta ? (p.promosTarjeta || []) : []);
}

// Promos de varias unidades → {unidades, paga (en precios de una unidad), corta}.
// Los "X% off" a secas NO: ya vienen aplicados en p.precio.
export function leerPromo(txt) {
  const t = normTxt(txt);
  let m = t.match(/\b(\d)\s*x\s*(\d)\b/);
  if (m && +m[1] > +m[2] && +m[2] > 0) return { unidades: +m[1], paga: +m[2], corta: m[1] + "x" + m[2] };

  m = t.match(/\b(\d)\s*(?:do|da|ro|ra|to|ta|va|er)\b[^%\d]{0,18}?al\s*(\d{1,3})\s*%/);
  if (m) {
    const n = +m[1], off = +m[2];
    if (n >= 2 && n <= 9 && off > 0 && off <= 100) return { unidades: n, paga: n - off / 100, corta: m[1] + "do al " + off + "%" };
  }
  m = t.match(/(\d{1,3})\s*%[^%]{0,25}?\b(\d)\s*(?:do|da|ro|ra|to|ta|va|er)\b/);
  if (m) {
    const n = +m[2], off = +m[1];
    if (n >= 2 && n <= 9 && off > 0 && off <= 100) return { unidades: n, paga: n - off / 100, corta: m[2] + "do al " + off + "%" };
  }
  m = t.match(/(\d{1,3})\s*%[^%]{0,20}?\blleva\w*\s*(\d)\b/) || t.match(/\blleva\w*\s*(\d)\b[^%]{0,20}?(\d{1,3})\s*%/);
  if (m) {
    const a = +m[1], b = +m[2];
    const pct = a > 9 ? a : b, uni = a > 9 ? b : a;
    if (uni >= 2 && uni <= 9 && pct > 0 && pct < 100) return { unidades: uni, paga: uni * (1 - pct / 100), corta: pct + "% x" + uni };
  }
  return null;
}

export function promoUnitaria(p) {
  if (!p || p.precio == null) return null;
  let mejor = null;
  promosVisibles(p).forEach(txt => {
    const d = leerPromo(txt);
    if (!d || d.paga >= d.unidades) return;
    const unitario = p.precio * d.paga / d.unidades;
    if (!mejor || unitario < mejor.unitario) {
      mejor = { unitario, total: p.precio * d.paga, unidades: d.unidades, corta: d.corta, texto: txt,
                off: Math.round((1 - d.paga / d.unidades) * 100) };
    }
  });
  return mejor;
}

// Precio por unidad que se ve en pantalla: con la promo de varias unidades aplicada.
export function precioEfectivo(p) {
  const pr = promoUnitaria(p);
  return pr ? pr.unitario : p.precio;
}
// Precio "de referencia" (sin ninguna rebaja) para mostrar tachado.
export function precioReferencia(p) {
  return Math.max(p.lista || 0, p.precio || 0);
}
export function ahorroPct(p) {
  const ref = precioReferencia(p), ef = precioEfectivo(p);
  return ref > 0 && ef < ref ? Math.round((1 - ef / ref) * 100) : 0;
}

// Cuánto se paga por `cant` unidades aprovechando la promo (grupos completos).
export function totalPor(p, cant) {
  const pr = promoUnitaria(p);
  if (!pr) return p.precio * cant;
  const grupos = Math.floor(cant / pr.unidades), resto = cant - grupos * pr.unidades;
  return grupos * pr.total + resto * p.precio;
}

// --- Cuánto rinde ---------------------------------------------------------
export const UNIDAD = {
  peso: { corta: "kg", nombre: "kilo" }, vol: { corta: "L", nombre: "litro" },
  uni: { corta: "un", nombre: "unidad" }, metro: { corta: "m", nombre: "metro" },
};
const aNum = s => parseFloat(String(s).replace(",", "."));
function escalar(cant, uni) {
  if (/^(grs?|gramos?|g)$/.test(uni)) return { cant: cant / 1000, tipo: "peso" };
  if (/^(kgs?|kilos?)$/.test(uni)) return { cant, tipo: "peso" };
  if (/^(mls?|cc)$/.test(uni)) return { cant: cant / 1000, tipo: "vol" };
  return { cant, tipo: "vol" };
}
export function medida(nombre) {
  const t = normTxt(nombre);
  let m = t.match(/(\d{1,2})\s*[x*]\s*(\d+(?:[.,]\d+)?)\s*(kgs?|kilos?|grs?|gramos?|g|mls?|cc|lts?|litros?|l)\b/);
  if (m) return escalar(+m[1] * aNum(m[2]), m[3]);
  // "x6 23.5 grs", "x 12 30 g": la cantidad va antes del peso de cada uno
  m = t.match(/\bx\s*(\d{1,2})\s+(\d+(?:[.,]\d+)?)\s*(kgs?|kilos?|grs?|gramos?|g|mls?|cc|lts?|litros?|l)\b/);
  if (m && +m[1] > 1) return escalar(+m[1] * aNum(m[2]), m[3]);
  m = t.match(/(\d+(?:[.,]\d+)?)\s*(kgs?|kilos?|grs?|gramos?|g|mls?|cc|lts?|litros?|l)\b/);
  if (m) return escalar(aNum(m[1]), m[2]);
  m = t.match(/(\d+(?:[.,]\d+)?)\s*(mts?|metros?)\b/);
  if (m) return { cant: aNum(m[1]), tipo: "metro" };
  m = t.match(/(?:\bx\s*)?(\d{1,3})\s*(unidades?|unid|uni|un|u|rollos?|sobres?|saquitos?|capsulas?|barras?|latas?|potes?)\b/)
    || t.match(/\bpack\s*(?:x\s*)?(\d{1,3})\b/) || t.match(/\bx\s*(\d{1,3})\b/);
  if (m && +m[1] > 1) return { cant: +m[1], tipo: "uni" };
  return null;
}
export function porMedida(p) {
  if (!p) return null;
  const md = medida(p.nombre);
  if (!md || !(md.cant > 0)) return null;
  const precio = precioEfectivo(p);
  if (precio == null) return null;
  return { valor: precio / md.cant, tipo: md.tipo, uni: UNIDAD[md.tipo] };
}

// ¿Cuánto más barato es `alt` que `base`? Por medida si se miden igual; si no, null.
export function ventaja(alt, base) {
  const a = porMedida(alt), b = porMedida(base);
  if (a && b && a.tipo === b.tipo && b.valor > 0) {
    return { pct: Math.round((1 - a.valor / b.valor) * 100), porMedida: true, a, b };
  }
  return null;
}

// --- Carrito de Carrefour ------------------------------------------------------
// OJO: hay que REPETIR sku/qty/seller por artículo; con comas da HTTP 400.
export function linkCarrito(items) {
  const partes = items.map(x => "sku=" + encodeURIComponent(x.sku) + "&qty=" + x.cant
    + "&seller=" + encodeURIComponent(x.vendedor || "1"));
  return CARREFOUR + "/checkout/cart/add?" + partes.join("&") + "&sc=1";
}
export function topeDe(p) {
  const st = parseInt(p && p.stock, 10);
  return (st > 0 && st < 99 && (+p.multiplo || 1) === 1) ? st : 99;
}
