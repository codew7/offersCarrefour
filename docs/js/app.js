// Radar Carrefour · webapp móvil. Lee data/radar.json (lo genera motor/investigar.py en la PC).
import {
  ajustes, plata, numero, esc, normTxt, esOferta, soloPorTarjeta, promosVisibles, leerPromo,
  promoUnitaria, precioEfectivo, precioReferencia, ahorroPct, totalPor, porMedida, ventaja,
  linkCarrito, topeDe, TOPE_URL,
} from "./calc.js";

// ---------------------------------------------------------------- estado
const $ = s => document.querySelector(s);
const guardado = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } };
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

let R = null;                 // radar.json
const H = {};                 // habituales por id
const P = {};                 // todos los productos por id
let lista = guardado("radar.lista", {});        // sku -> {id, sku, vendedor, cant, hecho, p}
let enviado = guardado("radar.enviado", false);
let ocultos = new Set(guardado("radar.ocultos", []));
let tab = ["feed", "ofertas", "lista"].includes(new URLSearchParams(location.search).get("tab"))
  ? new URLSearchParams(location.search).get("tab") : "feed";
const filtro = { q: "", rapido: "todo", cat: "", orden: "interes", cuantos: 40 };

ajustes.tarjeta = guardado("radar.tarjeta", false);
document.documentElement.dataset.theme = guardado("radar.tema", "dark");

// ---------------------------------------------------------------- datos
async function cargar() {
  $("#vista").innerHTML = '<div class="lista">' + '<div class="skel"></div>'.repeat(6) + "</div>";
  try {
    const r = await fetch("data/radar.json", { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    R = await r.json();
  } catch (e) {
    $("#actualizado").textContent = "Sin datos";
    $("#vista").innerHTML = '<div class="vacio">No pude leer <b>data/radar.json</b>.<br>' +
      "Corré <b>investigar.bat</b> en la PC y subilo.<br><small>" + esc(e.message) + "</small></div>";
    return;
  }
  for (const h of R.habituales) { h.mio = true; h.interes = interesHabitual(h.compra); H[h.id] = h; P[h.id] = h; }
  for (const o of R.ofertas) P[o.id] = o;
  // La lista guarda una copia del producto; si hoy hay datos nuevos, se refresca.
  for (const k in lista) if (P[lista[k].id]) lista[k].p = P[lista[k].id];
  pintarCabecera();
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  pintar();
  const abrir = new URLSearchParams(location.search).get("abrir");
  if (abrir && P[abrir]) abrirDetalle(abrir);
}

// Lo tuyo arranca arriba, pero no todo igual: pesa cuántas veces y hace cuánto.
function interesHabitual(c) {
  let i = c.veces >= 4 ? 100 : c.veces === 3 ? 95 : c.veces === 2 ? 85 : 72;
  if (c.haceDias > 180) i -= 20;
  else if (c.haceDias > 90) i -= 8;
  return i;
}

function haceCuanto(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 60) return "hace " + Math.max(1, min) + " min";
  const h = Math.round(min / 60);
  if (h < 24) return "hace " + h + " h";
  const d = Math.round(h / 24);
  return "hace " + d + (d === 1 ? " día" : " días");
}
function pintarCabecera() {
  const viejo = (Date.now() - new Date(R.generado).getTime()) > 2 * 864e5;
  $("#actualizado").innerHTML = (viejo ? '<span style="color:var(--ambar)">⚠ ' : "<span>") +
    "Actualizado " + haceCuanto(R.generado) + "</span>";
}

// ---------------------------------------------------------------- helpers de producto
const visible = p => !ocultos.has(p.id);
const subcat = p => String(p.cat || "").split("›").pop().trim();
function promoCorta(t) {
  const d = leerPromo(t);
  if (d) return d.corta;
  return String(t).replace(/\s+(Max|Combinable|Iguales|Mi Crf)\b.*$/i, "").slice(0, 26);
}
function sustitucion(o) {
  const base = o.sustituyeA && H[o.sustituyeA];
  if (!base) return null;
  const v = ventaja(o, base);
  return v && v.pct >= 8 ? { base, ...v } : null;
}
function textoReponer(r) {
  if (r == null) return "";
  if (r <= 0) return "Toca reponer";
  return r === 1 ? "Reponer mañana" : "Reponer en " + r + " días";
}

// ---------------------------------------------------------------- tarjeta
const ICO_MAS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const ICO_OK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function chips(p, ctx = {}) {
  const c = [];
  const ah = ahorroPct(p);
  if (ah > 0) c.push(`<span class="chip v">−${ah}%</span>`);
  const pr = promoUnitaria(p);
  if (pr) c.push(`<span class="chip v">${esc(pr.corta)}</span>`);
  else promosVisibles(p).slice(0, 1).forEach(t => { if (!/tarjeta carrefour 15%/i.test(t)) c.push(`<span class="chip">${esc(promoCorta(t))}</span>`); });
  if (soloPorTarjeta(p)) c.push('<span class="chip a">Con Tarjeta</span>');
  const v = p.veredicto && p.veredicto.tipo;
  if (v === "minimo") c.push('<span class="chip b">Mínimo histórico</span>');
  else if (v === "falsa") c.push('<span class="chip r">Oferta dudosa</span>');
  else if (v === "bueno") c.push(`<span class="chip b">${esc(p.veredicto.texto)}</span>`);
  if (p.compra && p.compra.reponerEn != null && p.compra.reponerEn <= 5) c.push(`<span class="chip a">${textoReponer(p.compra.reponerEn)}</span>`);
  const s = ctx.sust || (!p.mio && sustitucion(p));
  if (s) c.push(`<span class="chip p">−${s.pct}% por ${s.a.uni.nombre}</span>`);
  return c.join("");
}

function linea(p, ctx = {}) {
  if (ctx.sust) return "En vez de " + esc(ctx.sust.base.nombre);
  if (p.mio && p.compra) {
    const c = p.compra, partes = [];
    partes.push(c.cadaDias ? "Lo comprás cada ~" + c.cadaDias + " días" : "Lo compraste " + c.veces + (c.veces === 1 ? " vez" : " veces"));
    if (c.haceDias != null) partes.push("última hace " + c.haceDias + " d");
    return partes.join(" · ");
  }
  return esc(p.motivo || "");
}

function tarjeta(p, ctx = {}) {
  const ef = precioEfectivo(p), ref = precioReferencia(p), rebaja = ef < ref - 0.5;
  const enLista = !!lista[p.sku];
  const cls = esOferta(p) ? (soloPorTarjeta(p) ? " tarjeta" : " oferta") : "";
  return `<article class="prod${cls}" data-abrir="${p.id}">
    <div class="foto">${p.img ? `<img loading="lazy" src="${esc(p.img)}" alt="">` : ""}</div>
    <div class="cuerpo">
      <div class="nombre">${esc(p.nombre)}</div>
      <div class="precio-l num"><span class="precio${rebaja ? " rebaja" : ""}">${plata(ef)}</span>${rebaja ? `<span class="tachado">${plata(ref)}</span>` : ""}</div>
      <div class="chips">${chips(p, ctx)}</div>
      <div class="motivo">${linea(p, ctx)}</div>
    </div>
    ${p.sku ? `<button class="add${enLista ? " on" : ""}" data-add="${p.id}" aria-label="${enLista ? "Quitar de la lista" : "Agregar a la lista"}">${enLista ? ICO_OK : ICO_MAS}</button>` : "<span></span>"}
  </article>`;
}

// ---------------------------------------------------------------- vista: Para vos
function seccion(titulo, sub, items, ctxDe, mas) {
  if (!items.length) return "";
  return `<div class="sec"><h2>${titulo}</h2>${mas ? `<button class="mas" data-ir="${mas}">Ver todo</button>` : `<small>${sub}</small>`}</div>
    <div class="lista">${items.map(p => tarjeta(p, ctxDe ? ctxDe(p) : {})).join("")}</div>`;
}

function vistaFeed() {
  const hab = R.habituales.filter(visible);
  const usados = new Set();
  const reponer = hab.filter(h => h.compra.reponerEn != null && h.compra.reponerEn <= 5)
    .sort((a, b) => (esOferta(b) - esOferta(a)) || Math.abs(a.compra.reponerEn) - Math.abs(b.compra.reponerEn));
  reponer.forEach(h => usados.add(h.id));
  const mios = hab.filter(h => esOferta(h) && !usados.has(h.id))
    .sort((a, b) => b.compra.veces - a.compra.veces || ahorroPct(b) - ahorroPct(a));
  const sust = R.ofertas.filter(visible).map(o => [o, sustitucion(o)]).filter(x => x[1])
    .sort((a, b) => b[1].pct - a[1].pct);
  const sustIds = new Set(sust.map(x => x[0].id));
  const interesan = R.ofertas.filter(o => visible(o) && !sustIds.has(o.id) && o.interes >= 60)
    .sort((a, b) => b.interes - a.interes || ahorroPct(b) - ahorroPct(a));

  const st = R.stats || {};
  const resumen = R.resumen || "Estas son las ofertas de hoy en las góndolas donde comprás.";
  const ahorroHoy = mios.length + reponer.filter(esOferta).length;
  const sustMap = new Map(sust);
  return `<section class="hero">
      <span class="hero-et">${st.motor === "claude" ? "✦ Resumen de Claude" : "Resumen"}</span>
      <p>${esc(resumen)}</p>
      <div class="kpis num">
        <div class="kpi"><b>${ahorroHoy}</b><span>de lo tuyo en oferta</span></div>
        <div class="kpi"><b>${reponer.length}</b><span>toca reponer</span></div>
        <div class="kpi"><b>${(st.revisados || 0).toLocaleString("es-AR")}</b><span>revisados</span></div>
      </div>
    </section>
    ${seccion("Toca reponer", reponer.length + " productos", reponer.slice(0, 15))}
    ${seccion("Lo tuyo, en oferta", mios.length + " productos", mios.slice(0, 20), null, mios.length > 20 ? "mios" : "")}
    ${seccion("Más barato que lo de siempre", sust.length + " sustitutos", sust.slice(0, 12).map(x => x[0]), p => ({ sust: sustMap.get(p) }), sust.length > 12 ? "sust" : "")}
    ${seccion("Te puede interesar", "", interesan.slice(0, 20), null, "todo")}
    ${!reponer.length && !mios.length && !sust.length && !interesan.length ? '<div class="vacio">Hoy no hay nada para vos.</div>' : ""}`;
}

// ---------------------------------------------------------------- vista: Ofertas
function poolOfertas() {
  return R.habituales.filter(esOferta).concat(R.ofertas).filter(visible);
}
function filtrar() {
  const q = normTxt(filtro.q).split(/\s+/).filter(Boolean);
  let l = poolOfertas().filter(p => {
    if (filtro.cat && subcat(p) !== filtro.cat) return false;
    if (filtro.rapido === "mios" && !p.mio) return false;
    if (filtro.rapido === "sust" && (p.mio || !sustitucion(p))) return false;
    if (filtro.rapido === "min" && !(p.veredicto && (p.veredicto.tipo === "minimo" || p.veredicto.tipo === "bueno"))) return false;
    if (filtro.rapido === "30" && ahorroPct(p) < 30) return false;
    if (q.length) { const t = normTxt(p.nombre + " " + (p.marca || "")); if (!q.every(w => t.includes(w))) return false; }
    return true;
  });
  const pm = p => { const m = porMedida(p); return m ? m.valor : Infinity; };
  const ord = {
    interes: (a, b) => b.interes - a.interes || ahorroPct(b) - ahorroPct(a),
    ahorro: (a, b) => ahorroPct(b) - ahorroPct(a),
    medida: (a, b) => pm(a) - pm(b),
    precio: (a, b) => precioEfectivo(a) - precioEfectivo(b),
    nombre: (a, b) => a.nombre.localeCompare(b.nombre, "es"),
  }[filtro.orden];
  return l.sort(ord);
}
function vistaOfertas() {
  const cats = [...new Set(poolOfertas().map(subcat).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  const rap = [["todo", "Todo"], ["mios", "Lo mío"], ["sust", "Sustitutos"], ["min", "Buen precio"], ["30", "−30% o más"]];
  return `<div class="buscador">
      <label class="campo"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-3.5-3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        <input id="q" type="search" placeholder="Buscar en las ofertas" value="${esc(filtro.q)}" autocomplete="off"></label>
      <div class="filas">
        ${rap.map(([k, t]) => `<button class="fchip${filtro.rapido === k ? " on" : ""}" data-rapido="${k}">${t}</button>`).join("")}
      </div>
      <div class="filas">
        <select class="fchip" id="fcat"><option value="">Todas las góndolas</option>${cats.map(c => `<option${c === filtro.cat ? " selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <select class="fchip" id="forden">
          ${[["interes", "Más relevantes"], ["ahorro", "Mayor ahorro"], ["medida", "Mejor $ por kilo/litro"], ["precio", "Menor precio"], ["nombre", "A-Z"]]
            .map(([k, t]) => `<option value="${k}"${filtro.orden === k ? " selected" : ""}>${t}</option>`).join("")}
        </select>
      </div>
    </div>
    <div id="resOfertas"></div>`;
}
function pintarResultados() {
  const l = filtrar();
  const muestra = l.slice(0, filtro.cuantos);
  $("#resOfertas").innerHTML = `<div class="conteo">${l.length} ofertas</div>
    <div class="lista">${muestra.map(p => tarjeta(p)).join("") || '<div class="vacio">Nada con esos filtros.</div>'}</div>
    ${l.length > muestra.length ? `<button class="btn sec2" data-vermas>Ver ${Math.min(40, l.length - muestra.length)} más</button>` : ""}`;
}

// ---------------------------------------------------------------- vista: Lista
function items() { return Object.values(lista); }
function vistaLista() {
  const its = items();
  if (!its.length) return '<div class="vacio" style="padding-top:60px">Tu lista está vacía.<br>Tocá <b>+</b> en cualquier producto para sumarlo.</div>';
  let total = 0, ref = 0, hechos = 0;
  its.forEach(x => { total += totalPor(x.p, x.cant); ref += precioReferencia(x.p) * x.cant; if (x.hecho) hechos++; });
  const url = linkCarrito(its);
  const pesos = its.some(x => (+x.p.multiplo || 1) !== 1);
  its.sort((a, b) => (a.hecho - b.hecho) || subcat(a.p).localeCompare(subcat(b.p), "es"));
  return `<section class="total">
      <div class="total-l"><div><small>Total estimado</small><br><b class="num">${plata(total)}</b></div>
        <div style="text-align:right"><small>${its.length} productos</small><div class="ahorro num">${ref > total + 1 ? "Ahorrás " + plata(ref - total) : ""}</div></div></div>
      <div class="prog"><i style="width:${Math.round(hechos / its.length * 100)}%"></i></div>
      <small>${hechos} de ${its.length} en el changuito</small>
      <button class="btn" data-enviar>Enviar al carrito de Carrefour</button>
      ${enviado ? '<div class="aviso">Ya lo enviaste una vez. Carrefour <b>suma</b> a lo que ya hay: si reenviás, vaciá antes el carrito en la web.</div>' : ""}
      ${url.length > TOPE_URL ? '<div class="aviso">La lista es muy larga para un solo envío: Carrefour cortaría artículos. Mandala en dos veces.</div>' : ""}
      ${pesos ? '<div class="aviso">Lo que se vende por peso entra al carrito en fracciones (ej. 1 = 0,2 kg).</div>' : ""}
      <div class="btn-fila"><button class="btn sec2" data-compartir>Compartir</button><button class="btn sec2" data-vaciar>Vaciar</button></div>
    </section>
    <div class="lista">${its.map(itemLista).join("")}</div>`;
}
function itemLista(x) {
  const p = x.p, pr = promoUnitaria(p);
  let pista = "";
  if (pr && x.cant % pr.unidades) pista = `<div class="peso" style="color:var(--verde)">Sumá ${pr.unidades - x.cant % pr.unidades} para el ${esc(pr.corta)}</div>`;
  const mult = +p.multiplo || 1;
  return `<div class="item${x.hecho ? " hecho" : ""}">
    <button class="check" data-hecho="${x.sku}" aria-label="Marcar">${x.hecho ? ICO_OK : ""}</button>
    <div class="foto" data-abrir="${p.id}">${p.img ? `<img loading="lazy" src="${esc(p.img)}" alt="">` : ""}</div>
    <div class="cuerpo">
      <div class="nombre" data-abrir="${p.id}">${esc(p.nombre)}</div>
      <div class="item-pie">
        <span class="precio num" style="font-size:15px">${plata(totalPor(p, x.cant))}</span>
        <div class="stepper"><button data-cant="${x.sku}" data-d="-1" aria-label="Menos">−</button><span class="num">${x.cant}</span><button data-cant="${x.sku}" data-d="1" aria-label="Más">+</button></div>
      </div>
      ${pista}${mult !== 1 ? `<div class="peso">1 = ${numero(mult)} ${esc(p.unidadMedida || "kg")} en el carrito</div>` : ""}
    </div>
  </div>`;
}

// ---------------------------------------------------------------- hoja de detalle
function grafico(serie) {
  if (!serie || serie.length < 2) return "";
  const W = 320, Hh = 90, pad = 6;
  const xs = serie.map(s => new Date(s[0]).getTime()), ys = serie.map(s => s[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = t => pad + (x1 === x0 ? 0 : (t - x0) / (x1 - x0)) * (W - 2 * pad);
  const Y = v => pad + (y1 === y0 ? 0.5 : 1 - (v - y0) / (y1 - y0)) * (Hh - 2 * pad);
  // Escalonado: el precio vale hasta el siguiente cambio.
  let d = "";
  serie.forEach((s, i) => {
    const x = X(xs[i]), y = Y(s[1]);
    d += i ? ` H${x.toFixed(1)} V${y.toFixed(1)}` : `M${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  const ultimo = serie[serie.length - 1];
  const f = s => new Date(s).toLocaleDateString("es-AR", { day: "numeric", month: "short" });
  return `<div class="bloque"><h4>Precio en el tiempo</h4>
    <svg class="graf" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="var(--acento)" stroke-width="2.2" vector-effect="non-scaling-stroke"/>
      <circle cx="${X(xs[xs.length - 1])}" cy="${Y(ultimo[1])}" r="3.5" fill="var(--acento)"/></svg>
    <div class="graf-ej num"><span>${f(serie[0][0])}</span><span>mín ${plata(y0)} · máx ${plata(y1)}</span><span>hoy</span></div></div>`;
}
function alternativas(p) {
  // Por "unidad" no se compara: 12 tapas de empanada no reemplazan 2 de tarta.
  const pm = porMedida(p);
  if (!pm || pm.tipo === "uni") return "";
  const alts = poolOfertas().filter(o => o.id !== p.id && o.catId === p.catId)
    .map(o => [o, porMedida(o)]).filter(([, m]) => m && m.tipo === pm.tipo && m.valor < pm.valor * 0.97)
    .sort((a, b) => a[1].valor - b[1].valor).slice(0, 4);
  if (!alts.length) return "";
  return `<div class="bloque"><h4>Rinden más</h4>${alts.map(([o, m]) => `<div class="alt" data-abrir="${o.id}">
      <div class="foto">${o.img ? `<img loading="lazy" src="${esc(o.img)}" alt="">` : ""}</div>
      <div class="cuerpo"><div class="nombre">${esc(o.nombre)}</div>
      <div class="chips"><span class="chip p">${plata(m.valor)}/${m.uni.corta} · −${Math.round((1 - m.valor / pm.valor) * 100)}%</span></div></div></div>`).join("")}</div>`;
}
function abrirDetalle(id) {
  const p = P[id]; if (!p) return;
  const ef = precioEfectivo(p), ref = precioReferencia(p), pr = promoUnitaria(p), pm = porMedida(p);
  const enLista = !!lista[p.sku], s = !p.mio && sustitucion(p);
  const c = p.compra;
  const proms = promosVisibles(p);
  $("#sheetCuerpo").innerHTML = `<div class="det">
    <div class="det-foto">${p.img ? `<img src="${esc(p.img.replace(/-200-200\//, "-500-500/"))}" alt="">` : ""}</div>
    <h3>${esc(p.nombre)}</h3><div class="marca-t">${esc(p.marca || "")} · ${esc(subcat(p))}</div>
    <div class="precio-l num"><span class="precio${ef < ref - 0.5 ? " rebaja" : ""}">${plata(ef, true)}</span>${ef < ref - 0.5 ? `<span class="tachado">${plata(ref, true)}</span>` : ""}
      ${pm ? `<span class="chip">≈ ${plata(pm.valor)} por ${pm.uni.nombre}</span>` : ""}</div>
    <div class="chips">${chips(p)}</div>
    ${pr ? `<div class="bloque"><h4>Promo</h4><p>Llevando <b>${pr.unidades}</b> pagás <b>${plata(pr.total, true)}</b> en total · ${esc(pr.corta)}</p>
      <p style="color:var(--txt3);font-size:13px">${esc(pr.texto)}</p></div>`
      : proms.length ? `<div class="bloque"><h4>Promos</h4>${proms.map(t => `<p>${esc(t)}</p>`).join("")}</div>` : ""}
    ${p.veredicto && p.veredicto.tipo !== "nuevo" ? `<div class="bloque"><h4>¿Es buen precio?</h4><p>${esc(p.veredicto.texto)}</p></div>` : ""}
    ${grafico(R.precios && R.precios[p.id])}
    ${c ? `<div class="bloque"><h4>Tus compras</h4><p>${c.veces} ${c.veces === 1 ? "vez" : "veces"}${c.cadaDias ? ", cada ~" + c.cadaDias + " días" : ""}${c.haceDias != null ? " · última hace " + c.haceDias + " días" : ""}</p>
      ${c.ultimoPrecio ? `<p>La última vez pagaste ${plata(c.ultimoPrecio)} · hoy ${plata(ef)} <b style="color:${ef <= c.ultimoPrecio ? "var(--verde)" : "var(--rojo)"}">${ef <= c.ultimoPrecio ? "−" : "+"}${Math.abs(Math.round((ef / c.ultimoPrecio - 1) * 100))}%</b></p>` : ""}
      ${c.reponerEn != null ? `<p>${textoReponer(c.reponerEn)}</p>` : ""}</div>` : ""}
    ${s ? `<div class="bloque"><h4>Sustituto</h4><p>En vez de <b>${esc(s.base.nombre)}</b>: ${plata(s.a.valor)} contra ${plata(s.b.valor)} por ${s.a.uni.nombre} (<b style="color:var(--verde)">−${s.pct}%</b>).</p></div>` : ""}
    ${!p.mio && p.motivo ? `<div class="bloque"><h4>Por qué te lo muestro</h4><p>${esc(p.motivo)}</p></div>` : ""}
    ${alternativas(p)}
    ${p.sku ? `<button class="btn" data-add="${p.id}">${enLista ? "✓ En tu lista · quitar" : "Agregar a la lista"}</button>` : ""}
    <div class="btn-fila"><a class="btn sec2" href="${esc(p.link)}" target="_blank" rel="noopener">Ver en Carrefour</a>
      ${p.mio ? "" : `<button class="btn sec2" data-ocultar="${p.id}">No me interesa</button>`}</div>
  </div>`;
  $("#sheet").hidden = false;
  $(".sheet-panel").scrollTop = 0;
}
function abrirAjustes() {
  const st = R ? R.stats || {} : {};
  const tema = document.documentElement.dataset.theme;
  $("#sheetCuerpo").innerHTML = `<div class="det"><h3>Ajustes</h3>
    <div class="bloque">
      <div class="ajuste"><p>Contar Tarjeta / Cuenta Digital<small>Suma las promos que sólo valen pagando con Tarjeta Carrefour.</small></p>
        <button class="switch${ajustes.tarjeta ? " on" : ""}" data-tarjeta aria-label="Tarjeta"></button></div>
      <div class="ajuste"><p>Tema</p><div class="seg">${[["auto", "Auto"], ["dark", "Oscuro"], ["light", "Claro"]]
        .map(([k, t]) => `<button class="${tema === k ? "on" : ""}" data-tema="${k}">${t}</button>`).join("")}</div></div>
      <div class="ajuste"><p>Ocultos: ${ocultos.size}<small>Copialos a <b>motor/privado/descartes.txt</b> en la PC para no volver a verlos.</small></p>
        ${ocultos.size ? '<button class="fchip" data-copiar-ocultos>Copiar</button>' : ""}</div>
      ${ocultos.size ? '<div class="ajuste"><p>Volver a mostrar los ocultos</p><button class="fchip" data-restaurar>Restaurar</button></div>' : ""}
    </div>
    ${R ? `<div class="bloque"><h4>Datos</h4><p>Generados el ${new Date(R.generado).toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short" })}</p>
      <p>${(st.revisados || 0).toLocaleString("es-AR")} productos revisados en ${st.gondolas || 0} góndolas · ${R.ofertas.length} ofertas relevantes · ${st.motor === "claude" ? "curado por Claude" : "curado por reglas"}</p></div>` : ""}
  </div>`;
  $("#sheet").hidden = false;
}
function cerrarSheet() { $("#sheet").hidden = true; }

// ---------------------------------------------------------------- acciones
function toast(t) {
  const el = $("#toast"); el.textContent = t; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 2200);
}
function guardarLista() { guardar("radar.lista", lista); actualizarBadge(); }
function actualizarBadge() {
  const n = items().filter(x => !x.hecho).length, b = $("#badgeLista");
  b.hidden = !n; b.textContent = n;
}
function alternar(id) {
  const p = P[id]; if (!p || !p.sku) return;
  if (lista[p.sku]) { delete lista[p.sku]; toast("Quitado de la lista"); }
  else {
    const pr = promoUnitaria(p);
    lista[p.sku] = { id: p.id, sku: p.sku, vendedor: p.vendedor || "1", cant: Math.min(pr ? pr.unidades : 1, topeDe(p)), hecho: false, p };
    toast(pr ? `Agregado ×${pr.unidades} para el ${pr.corta}` : "Agregado a la lista");
  }
  guardarLista();
}
function enviar() {
  const its = items();
  if (!its.length) return;
  const url = linkCarrito(its);
  if (url.length > TOPE_URL && !confirm("La lista es muy larga y Carrefour puede cortar artículos. ¿Enviar igual?")) return;
  if (enviado && !confirm("Ya enviaste esta lista. Carrefour SUMA a lo que hay en el carrito: si no lo vaciaste, quedará el doble. ¿Enviar igual?")) return;
  window.open(url, "carritoCarrefour");
  enviado = true; guardar("radar.enviado", true);
  pintar();
}
async function compartir() {
  const t = "Lista Carrefour\n" + items().map(x => `${x.hecho ? "✓" : "•"} ${x.cant} × ${x.p.nombre}`).join("\n");
  try { if (navigator.share) { await navigator.share({ text: t }); return; } } catch { return; }
  try { await navigator.clipboard.writeText(t); toast("Lista copiada"); } catch { toast("No se pudo copiar"); }
}

document.addEventListener("click", e => {
  const t = e.target.closest("[data-add],[data-abrir],[data-cerrar],[data-ir],[data-rapido],[data-vermas],[data-hecho],[data-cant],[data-enviar],[data-vaciar],[data-compartir],[data-ocultar],[data-tarjeta],[data-tema],[data-copiar-ocultos],[data-restaurar],.tab");
  if (!t) return;
  const d = t.dataset;
  if (t.classList.contains("tab")) { irA(d.tab); return; }
  if (d.add) { e.stopPropagation(); alternar(d.add); refrescar(); if (!$("#sheet").hidden && t.classList.contains("btn")) abrirDetalle(d.add); return; }
  if (d.abrir) { abrirDetalle(d.abrir); return; }
  if ("cerrar" in d) { cerrarSheet(); return; }
  if (d.ir) { filtro.rapido = d.ir === "todo" ? "todo" : d.ir; filtro.orden = "interes"; filtro.cuantos = 40; irA("ofertas"); return; }
  if (d.rapido) { filtro.rapido = d.rapido; filtro.cuantos = 40; document.querySelectorAll("[data-rapido]").forEach(b => b.classList.toggle("on", b === t)); pintarResultados(); return; }
  if ("vermas" in d) { filtro.cuantos += 40; pintarResultados(); return; }
  if (d.hecho) { const x = lista[d.hecho]; if (x) { x.hecho = !x.hecho; guardarLista(); pintar(); } return; }
  if (d.cant) { const x = lista[d.cant]; if (x) { x.cant = Math.max(1, Math.min(topeDe(x.p), x.cant + +d.d)); guardarLista(); pintar(); } return; }
  if ("enviar" in d) { enviar(); return; }
  if ("compartir" in d) { compartir(); return; }
  if ("vaciar" in d) { if (confirm("¿Vaciar la lista? (no toca el carrito de Carrefour)")) { lista = {}; guardarLista(); pintar(); } return; }
  if (d.ocultar) { ocultos.add(d.ocultar); guardar("radar.ocultos", [...ocultos]); cerrarSheet(); toast("Oculto. Lo podés restaurar en Ajustes."); pintar(); return; }
  if ("tarjeta" in d) { ajustes.tarjeta = !ajustes.tarjeta; guardar("radar.tarjeta", ajustes.tarjeta); t.classList.toggle("on", ajustes.tarjeta); pintar(); return; }
  if (d.tema) { document.documentElement.dataset.theme = d.tema; guardar("radar.tema", d.tema); abrirAjustes(); return; }
  if ("copiarOcultos" in d) { navigator.clipboard.writeText([...ocultos].join("\n")).then(() => toast("Copiados " + ocultos.size + " ids"), () => toast("No se pudo copiar")); return; }
  if ("restaurar" in d) { ocultos.clear(); guardar("radar.ocultos", []); abrirAjustes(); pintar(); return; }
});
document.addEventListener("input", e => {
  if (e.target.id === "q") { filtro.q = e.target.value; filtro.cuantos = 40; pintarResultados(); }
});
document.addEventListener("change", e => {
  if (e.target.id === "fcat") { filtro.cat = e.target.value; filtro.cuantos = 40; pintarResultados(); }
  if (e.target.id === "forden") { filtro.orden = e.target.value; pintarResultados(); }
});
document.addEventListener("keydown", e => { if (e.key === "Escape") cerrarSheet(); });
$("#btnAjustes").addEventListener("click", abrirAjustes);

// ---------------------------------------------------------------- render
function irA(t) {
  tab = t;
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
  cerrarSheet();
  pintar();
  window.scrollTo({ top: 0 });
}
// Repinta sólo lo necesario: en Ofertas, la lista (así el buscador no pierde el foco).
function refrescar() {
  if (tab === "ofertas") pintarResultados(); else pintar();
}
function pintar() {
  actualizarBadge();
  if (!R) return;
  const v = $("#vista");
  if (tab === "feed") v.innerHTML = vistaFeed();
  else if (tab === "ofertas") { v.innerHTML = vistaOfertas(); pintarResultados(); }
  else v.innerHTML = vistaLista();
}

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
actualizarBadge();
cargar();

// ==== COMPARADOR DÍA (opcional) ==== borrar desde acá hasta "FIN COMPARADOR DÍA" para quitarlo.
// Interruptor en Ajustes, apagado por defecto; prendido, muestra un acceso arriba de todo.
{
  const prendido = () => guardado("radar.comparador", false);
  const acceso = () => {
    let a = $("#irComparador");
    if (!prendido()) { if (a) a.remove(); return; }
    if (a) return;
    a = document.createElement("a");
    a.id = "irComparador"; a.className = "btn sec2"; a.href = "comparador/"; a.textContent = "Comparar precios con Día";
    a.style.cssText = "max-width:688px;margin:12px auto 0;width:calc(100% - 32px)";
    $("#vista").before(a);
  };
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-comparador]");
    if (b) { guardar("radar.comparador", !prendido()); b.classList.toggle("on", prendido()); acceso(); return; }
    const caja = $("#sheetCuerpo [data-tema]") && !$("#sheetCuerpo [data-comparador]") && $("#sheetCuerpo .bloque");
    if (caja) caja.insertAdjacentHTML("beforeend", `<div class="ajuste"><p>Comparador con Día<small>Muestra un acceso para comparar precios con Supermercados Día.</small></p>
      <button class="switch${prendido() ? " on" : ""}" data-comparador aria-label="Comparador con Día"></button></div>`);
  });
  acceso();
}
// ==== FIN COMPARADOR DÍA ====
