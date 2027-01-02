// Comparador Carrefour ↔ Día. En la PC lo sirve comparador/servidor.py (y se puede
// actualizar y buscar); en el celular sólo lee data/comparador.json.
import { plata, esc, normTxt, topeDe, medida, UNIDAD } from "../js/calc.js";
import { TIENDAS, promoDe, unitario, total, hay, duelo, plan, opciones, links } from "./cuentas.js";

const $ = s => document.querySelector(s);
const leer = (k, def) => { try { const v = localStorage.getItem("comparador." + k); return v ? JSON.parse(v) : def; } catch { return def; } };
const guardar = (k, v) => { try { localStorage.setItem("comparador." + k, JSON.stringify(v)); } catch {} };
try { document.documentElement.dataset.theme = JSON.parse(localStorage.getItem("radar.tema")) || "dark"; } catch {}

let D = null, enPC = false, tab = "comparar", ocupado = false;
let F = {};                                   // filas por clave
let compra = leer("compra", {});              // clave -> {k, c, d, cant, tienda}
let modo = leer("modo", "");                  // "" = la que más convenga
const enviados = leer("enviados", {});        // tienda -> true
const eqLocal = leer("equivalencias", {});    // sólo celular: id Carrefour -> {si, no:[]}
const envios = Object.assign({ c: {}, d: {} }, leer("envios", {}));
const filtro = { q: "", que: "mios", gana: "", orden: "ahorro", cuantos: 40 };
let busqueda = null;                          // {q, filas} de la búsqueda en las tiendas

const plural = (n, uno, varios) => n + " " + (n === 1 ? uno : varios);

// ---------------------------------------------------------------- datos
async function api(ruta, datos) {
  const r = await fetch("/api/" + ruta, datos === undefined ? {} :
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos) });
  const d = await r.json();
  if (!r.ok || d.ok === false) throw new Error(d.error || "Error " + r.status);
  return d;
}
async function detectarPC() {
  if (location.hostname !== "127.0.0.1") return false;
  try { return (await api("estado")).app === "comparador"; } catch { return false; }
}
async function cargar() {
  try {
    const r = await fetch("data/comparador.json", { cache: "no-store" });
    if (!r.ok) throw new Error();
    D = await r.json();
  } catch { D = null; }
  F = {};
  if (D) {
    D.filas.forEach(f => { if (!enPC) aplicarLocal(f); F[f.k] = f; });
    for (const k in compra) if (F[k]) { compra[k].c = F[k].c; compra[k].d = F[k].d; }
    guardar("compra", compra);
  }
  pintarCabecera(); pintar();
}
// Lo confirmado en el celular vive en el celular y se aplica encima de lo publicado.
function aplicarLocal(f) {
  const e = f.c && eqLocal[f.c.id]; if (!e) return;
  const no = e.no || [], todos = (f.tipo === "confirmado" ? [f.d] : []).concat(f.cand);
  const si = todos.find(d => d.id === e.si);
  if (si) { f.d = si; f.tipo = "confirmado"; }
  else if (f.tipo === "confirmado" && no.includes(f.d.id)) { f.d = null; f.tipo = "solo"; }
  f.cand = todos.filter(d => d !== f.d && !no.includes(d.id));
}
async function equivalencia(c, d, v) {
  try {
    if (enPC) await api("equivalencia", { c, d, v });
    else {
      const e = eqLocal[c] || (eqLocal[c] = {});
      const mio = e.si === d;
      e.no = (e.no || []).filter(x => x !== d);
      if (v === "si") e.si = d;
      else {
        if (mio) delete e.si;
        // Lo que vino confirmado de la PC, desde acá sólo se puede descartar.
        if (v === "no" || !mio) e.no.push(d);
      }
      guardar("equivalencias", eqLocal);
    }
    await cargar();
    aviso(v === "si" ? "Listo: ya se comparan" : v === "no" ? "Descartado" : "Deshecho");
  } catch (err) { aviso(err.message, 5000); }
}
function pintarCabecera() {
  if (!D) { $("#actualizado").textContent = "Sin datos todavía"; return; }
  const h = (Date.now() - new Date(D.generado)) / 36e5;
  const txt = h < 1 ? "hace un rato" : h < 24 ? "hace " + Math.round(h) + " h" : "hace " + plural(Math.round(h / 24), "día", "días");
  $("#actualizado").innerHTML = h > 48 ? `<span style="color:var(--ambar)">Precios de ${txt}: pueden haber cambiado</span>` : "Precios de " + txt;
}

// ---------------------------------------------------------------- piezas
const foto = p => `<div class="foto">${p && p.img ? `<img loading="lazy" src="${esc(p.img)}" alt="">` : ""}</div>`;
function porMedidaTxt(p) {
  const m = medida(p.nombre);
  return m && m.cant > 0 ? plata(unitario(p) / m.cant) + " por " + UNIDAD[m.tipo].nombre : "";
}
function precioTxt(p) {
  if (!hay(p)) return "Sin stock";
  const m = porMedidaTxt(p);
  return plata(unitario(p)) + (m ? " · " + m : "");
}
function lado(t, p, gana, conMedida) {
  const cab = `<span class="tienda ${t}">${TIENDAS[t].nombre}</span>`;
  if (!p) return `<div class="lado nada">${cab}<small>No está igual</small></div>`;
  let cuerpo = "<small>Sin stock</small>";
  if (hay(p)) {
    const pr = promoDe(p), u = unitario(p), ref = Math.max(p.lista || 0, p.precio);
    cuerpo = `<span class="precio-l num"><span class="precio">${plata(u)}</span>${u < ref - 0.5 ? `<span class="tachado">${plata(ref)}</span>` : ""}</span>
      ${pr ? `<span class="chips"><span class="chip v">llevando ${pr.unidades}</span></span>` : ""}${conMedida ? `<small>${porMedidaTxt(p)}</small>` : ""}`;
  }
  return `<a class="lado${gana ? " gana" : ""}${hay(p) ? "" : " nada"}" href="${esc(p.link)}" target="_blank" rel="noopener" title="Ver en ${TIENDAS[t].nombre}">${cab}${cuerpo}</a>`;
}
function notaDuelo(f) {
  const g = duelo(f);
  if (!g.gana && g.unica) return "Hoy no hay stock.";
  if (g.unica) return f.c && f.d ? `Hoy sólo hay en ${TIENDAS[g.gana].nombre}.` : "";
  let t = g.gana
    ? `Conviene <b>${TIENDAS[g.gana].nombre}</b>: ${g.distinto ? g.pct + "% menos por cantidad" : plata(g.dif) + " menos por unidad (" + g.pct + "%)"}.`
    : "Cuesta lo mismo en las dos.";
  // La promo de varias unidades puede dar vuelta el resultado si llevás una sola.
  const uno = duelo(f, 1);
  if (uno.gana !== g.gana) t += uno.gana ? ` Llevando una sola, conviene ${TIENDAS[uno.gana].nombre}.` : " Llevando una sola, da igual.";
  return t;
}
function fila(f) {
  const p = f.c || f.d, g = duelo(f), en = !!compra[f.k], puede = hay(f.c) || hay(f.d), nota = notaDuelo(f);
  return `<article class="fila"><div class="fila-cab">${foto(p)}
      <div class="cuerpo"><div class="nombre">${esc(p.nombre)}</div>
        <div class="motivo">${f.veces ? "Lo compraste " + plural(f.veces, "vez", "veces") : esc(String(p.cat || "").split("›").pop().trim())}</div></div>
      ${puede ? `<button class="add${en ? " on" : ""}" data-add="${f.k}" aria-label="${en ? "Quitar de mi compra" : "Sumar a mi compra"}">${en ? "✓" : "+"}</button>` : "<span></span>"}</div>
    <div class="duelo">${lado("c", f.c, g.gana === "c" && !g.unica, g.distinto)}${lado("d", f.d, g.gana === "d" && !g.unica, g.distinto)}</div>
    ${f.tipo === "confirmado" ? `<div class="nota">En Día: ${esc(f.d.nombre)} · <button class="link" data-eq="quitar" data-c="${f.c.id}" data-d="${f.d.id}">no es equivalente</button></div>` : ""}
    ${nota ? `<div class="nota">${nota}</div>` : ""}</article>`;
}

// ---------------------------------------------------------------- Comparar
function filtradas() {
  const q = normTxt(filtro.q).split(/\s+/).filter(Boolean);
  const l = D.filas.filter(f => {
    if (filtro.que === "mios" && (!f.veces || !f.d)) return false;
    if (filtro.que === "ofertas" && f.veces) return false;
    if (filtro.que === "solo" && f.d) return false;
    if (!hay(f.c) && !hay(f.d)) return false;
    if (filtro.gana) { const g = duelo(f); if (g.unica || g.gana !== filtro.gana) return false; }
    const t = normTxt(f.c.nombre + " " + f.c.marca + " " + (f.d ? f.d.nombre : ""));
    return q.every(w => t.includes(w));
  });
  const pct = new Map(l.map(f => { const g = duelo(f); return [f, g.unica ? -1 : g.gana ? g.pct : 0]; }));
  return l.sort({
    ahorro: (a, b) => pct.get(b) - pct.get(a) || (b.veces || 0) - (a.veces || 0),
    veces: (a, b) => (b.veces || 0) - (a.veces || 0) || pct.get(b) - pct.get(a),
    nombre: (a, b) => a.c.nombre.localeCompare(b.c.nombre, "es"),
  }[filtro.orden]);
}
const chipsDe = (campo, ops) => ops.map(([k, t]) => `<button class="fchip${filtro[campo] === k ? " on" : ""}" data-f="${campo}" data-v="${k}" aria-pressed="${filtro[campo] === k}">${t}</button>`).join("");
function vistaComparar() {
  if (!D) return `<div class="vacio">Todavía no hay precios para comparar.<br>${enPC ? "Tocá <b>Actualizar</b>: tarda alrededor de medio minuto." : "Abrí <b>comparar-dia.bat</b> en la PC, actualizá y publicá."}</div>`;
  const ordenes = [["ahorro", "Mayor diferencia"], ["veces", "Lo que más compro"], ["nombre", "A-Z"]];
  return `<div class="buscador"><form class="campo" id="fBuscar"><input id="q" type="search" placeholder="${enPC ? "Filtrar, o Enter para buscar en las tiendas" : "Filtrar por nombre o marca"}" value="${esc(filtro.q)}" autocomplete="off" aria-label="Buscar"></form>
      <div class="filas">${chipsDe("que", [["mios", "Lo que compro"], ["ofertas", "Otras ofertas"], ["solo", "Sólo en Carrefour"]])}</div>
      ${filtro.que === "solo" ? "" : `<div class="filas">${chipsDe("gana", [["", "Todos"], ["d", "Conviene Día"], ["c", "Conviene Carrefour"]])}
        <select class="fchip" id="orden" aria-label="Ordenar">${ordenes.map(([k, t]) => `<option value="${k}"${filtro.orden === k ? " selected" : ""}>${t}</option>`).join("")}</select></div>`}
    </div><div id="res"></div>`;
}
function pintarRes() {
  const el = $("#res"); if (!el) return;
  if (busqueda) {
    const l = busqueda.filas;
    el.innerHTML = `<div class="conteo">${l ? plural(l.length, "resultado", "resultados") + " en las tiendas" : "Buscando en las dos tiendas…"} para «${esc(busqueda.q)}» · <button class="link" data-volver>volver a mis productos</button></div>
      <div class="lista dos">${l ? l.map(fila).join("") || '<div class="vacio">Ninguna de las dos tiene algo con ese nombre.</div>' : '<div class="skel"></div>'.repeat(4)}</div>`;
    return;
  }
  const l = filtradas(), m = l.slice(0, filtro.cuantos), n = { c: 0, d: 0, igual: 0 };
  l.forEach(f => { const g = duelo(f); if (!g.unica) n[g.gana || "igual"]++; });
  el.innerHTML = `<div class="conteo">${plural(l.length, "producto", "productos")}${filtro.que === "solo" ? "" : ` · Día conviene en ${n.d}, Carrefour en ${n.c}, igual en ${n.igual}`}</div>
    <div class="lista dos">${m.map(fila).join("") || '<div class="vacio">Nada con esos filtros.</div>'}</div>
    ${l.length > m.length ? `<button class="btn sec2" data-mas>Ver ${Math.min(40, l.length - m.length)} más</button>` : ""}`;
}
async function buscarEnTiendas(q) {
  const b = busqueda = { q, filas: null };
  pintarRes();
  try {
    const r = await api("buscar", { q });
    // Si ya es uno de tus productos, se usa esa fila (con las veces y lo confirmado).
    b.filas = r.filas.map(f => F[f.k] || (F[f.k] = f));
  } catch (e) { if (busqueda === b) busqueda = null; aviso(e.message, 5000); }
  pintarRes();
}

// ---------------------------------------------------------------- Parecidos
const conCandidatos = () => D ? D.filas.filter(f => f.cand.length && f.tipo === "solo") : [];
function vistaParecidos() {
  const l = conCandidatos();
  if (!l.length) return '<div class="vacio">No hay parecidos para revisar.</div>';
  const cand = (f, d) => `<div class="cand">${foto(d)}<div class="cuerpo"><span class="tienda d">Día</span><div class="nombre">${esc(d.nombre)}</div>
      <div class="motivo num">${precioTxt(d)}${d.ean === f.c.ean ? " · mismo código de barras, pero el nombre dice otro tamaño" : ""}</div>
      <div class="cand-b"><button class="fchip si" data-eq="si" data-c="${f.c.id}" data-d="${d.id}">Es equivalente</button><button class="fchip" data-eq="no" data-c="${f.c.id}" data-d="${d.id}">No sirve</button></div></div></div>`;
  return `<p class="nota" style="margin:0 2px 14px">Esto lo comprás en Carrefour y en Día no está idéntico. Si alguno te sirve igual, marcalo y desde ahí se compara como los demás.</p>
    <div class="lista dos">${l.map(f => `<article class="fila"><div class="fila-cab">${foto(f.c)}<div class="cuerpo"><span class="tienda c">Carrefour</span><div class="nombre">${esc(f.c.nombre)}</div>
        <div class="motivo num">${precioTxt(f.c)}</div></div><span></span></div>${f.cand.map(d => cand(f, d)).join("")}</article>`).join("")}</div>`;
}

// ---------------------------------------------------------------- Mi compra
const NOMBRE = { reparto: "Repartir entre las dos", c: "Todo en Carrefour", d: "Todo en Día" };
const sinEnvios = () => envios.c.costo == null || envios.d.costo == null;
const modoUsado = o => modo || (o.mejor ? o.mejor.modo : "reparto");
const planActual = () => { const its = Object.values(compra); return plan(its, modoUsado(opciones(its, envios)), envios); };

function vistaCompra() {
  const its = Object.values(compra);
  if (!its.length) return '<div class="vacio" style="padding-top:50px">Tu compra está vacía.<br>Tocá <b>+</b> en los productos que necesites y acá ves dónde conviene cada uno.</div>';
  const ops = opciones(its, envios), usada = modoUsado(ops), act = ops.lista.find(o => o.modo === usada);
  const opcion = o => {
    const det = [], env = o.env.c + o.env.d;
    if (o.modo === "reparto") det.push(`${o.por.c.length} en Carrefour (${plata(o.sub.c)}), ${o.por.d.length} en Día (${plata(o.sub.d)})`);
    if (!sinEnvios() && o.total) det.push(env ? "incluye " + plata(env) + " de envío" : "envío gratis");
    o.bajoMinimo.forEach(t => det.push("no llega al mínimo de " + TIENDAS[t].nombre));
    if (o.faltan.length) det.push(o.faltan.length === 1 ? "falta 1 producto" : "faltan " + o.faltan.length + " productos");
    return `<button class="opcion${o.modo === usada ? " on" : ""}" data-modo="${o.modo}" aria-pressed="${o.modo === usada}"><span><b>${NOMBRE[o.modo]}</b>${o === ops.mejor ? '<span class="mejor">más barato</span>' : ""}</span><span class="num">${plata(o.total)}</span><small>${det.join(" · ")}</small></button>`;
  };
  const tiendas = ["c", "d"].filter(t => act.por[t].length);
  const botones = t => {
    const ls = links(t, act.por[t]);
    return ls.map((_, i) => `<button class="btn ${t === "c" ? "carre" : "dia"}" data-enviar="${t}" data-i="${i}">Enviar a ${TIENDAS[t].nombre}${ls.length > 1 ? ` (parte ${i + 1} de ${ls.length})` : ` · ${plural(act.por[t].length, "producto", "productos")}`}</button>`).join("") +
      (enviados[t] ? `<div class="aviso">Ya enviaste a ${TIENDAS[t].nombre}. La tienda <b>suma</b> a lo que hay: si reenviás, vaciá antes el carrito allá.</div>` : "");
  };
  return `<section class="total"><div class="total-l"><small>${plural(its.length, "producto", "productos")}</small><button class="link" data-vaciar>Vaciar</button></div>
      ${ops.lista.map(opcion).join("")}
      ${sinEnvios() ? '<div class="aviso">Estos totales no incluyen el envío. <button class="link" data-envios>Cargar costos de envío</button></div>' : ""}
      ${tiendas.map(botones).join("")}
      <button class="btn sec2" data-compartir>Compartir las listas</button></section>
    ${tiendas.map(t => `<div class="sec"><h2 class="tienda ${t}">${TIENDAS[t].nombre}</h2><small class="num">${plata(act.sub[t])}</small></div>
      <div class="lista dos">${act.por[t].map(x => itemCompra(x, t, usada)).join("")}</div>`).join("")}
    ${act.faltan.length ? `<div class="sec"><h2>No se consigue así</h2></div><div class="lista dos">${act.faltan.map(x => itemCompra(x, null, usada)).join("")}</div>` : ""}`;
}
function itemCompra(x, t, usada) {
  const p = t ? x[t] : x.c || x.d, o = t === "c" ? "d" : "c", pr = t && promoDe(p), notas = [];
  if (pr && x.cant % pr.unidades) notas.push(`Sumá ${pr.unidades - x.cant % pr.unidades} para aprovechar la promo`);
  if (t && +p.multiplo !== 1) notas.push(`1 = ${String(p.multiplo).replace(".", ",")} ${esc(p.unidadMedida)} en el carrito: el total es aproximado`);
  if (!t) notas.push(hay(x.c) || hay(x.d) ? "Sólo hay en " + TIENDAS[hay(x.c) ? "c" : "d"].nombre : "Sin stock");
  return `<div class="compra-item">${foto(p)}<div class="cuerpo"><div class="nombre">${esc(p.nombre)}</div>
      <div class="item-pie"><span class="precio num" style="font-size:15px">${t ? plata(total(p, x.cant)) : "—"}</span>
        <div class="stepper"><button data-cant="${x.k}" data-s="-1" aria-label="Menos">−</button><span class="num">${x.cant}</span><button data-cant="${x.k}" data-s="1" aria-label="Más">+</button></div></div>
      ${t && hay(x[o]) ? `<div class="motivo num">En ${TIENDAS[o].nombre}: ${plata(total(x[o], x.cant))}${usada === "reparto" ? ` · <button class="link" data-pasar="${x.k}" data-t="${o}">pasar a ${TIENDAS[o].nombre}</button>` : ""}</div>` : ""}
      ${notas.map(n => `<div class="peso">${n}</div>`).join("")}</div>
    <button class="quitar" data-add="${x.k}" aria-label="Quitar">×</button></div>`;
}
function guardarCompra() { guardar("compra", compra); badges(); }
function alternar(k) {
  if (compra[k]) delete compra[k];
  else {
    const f = F[k]; if (!f) return;
    // Arranca en la cantidad que activa la promo de la tienda que gana.
    const g = duelo(f).gana || (hay(f.c) ? "c" : "d"), pr = promoDe(f[g]);
    compra[k] = { k, c: f.c, d: f.d, cant: Math.min(pr ? pr.unidades : 1, topeDe(f[g])), tienda: null };
    aviso(pr ? `Sumado ×${pr.unidades}, por la promo` : "Sumado a tu compra");
  }
  guardarCompra();
  if (tab === "comparar") pintarRes(); else pintar();
}
function enviar(t, i) {
  if (enviados[t] && i === 0 && !confirm(`Ya enviaste a ${TIENDAS[t].nombre}. Si no vaciaste ese carrito, las cantidades se van a sumar. ¿Enviar igual?`)) return;
  window.open(links(t, planActual().por[t])[i], "carrito-" + t);
  enviados[t] = true; guardar("enviados", enviados); pintar();
}
async function compartir() {
  const pl = planActual();
  const txt = ["c", "d"].filter(t => pl.por[t].length).map(t => TIENDAS[t].nombre + "\n" + pl.por[t].map(x => `• ${x.cant} × ${x[t].nombre}`).join("\n")).join("\n\n");
  if (navigator.share) { try { await navigator.share({ text: txt }); } catch {} return; }
  try { await navigator.clipboard.writeText(txt); aviso("Listas copiadas"); } catch { aviso("No se pudo copiar"); }
}

// ---------------------------------------------------------------- ajustes
function abrirAjustes() {
  const campos = t => `<div class="bloque"><h4>Envío de ${TIENDAS[t].nombre}</h4><div class="campos">${[["costo", "Costo ($)"], ["gratis", "Gratis desde ($)"], ["minimo", "Mínimo ($)"]]
    .map(([k, n]) => `<label>${n}<input inputmode="numeric" data-envio="${t}.${k}" value="${envios[t][k] ?? ""}"></label>`).join("")}</div></div>`;
  const s = D && D.stats;
  $("#sheetCuerpo").innerHTML = `<div class="det"><h3>Envíos y datos</h3>
    <p class="nota">Mirá en cada tienda cuánto te cobran a tu dirección. Si no hay costo, poné 0; lo que no aplique, dejalo vacío.</p>${campos("c")}${campos("d")}
    ${s ? `<div class="bloque"><h4>Datos</h4><p>De ${s.vigentes} productos de tu historial que siguen en Carrefour, ${s.iguales} están idénticos en Día. Además hay ${s.ofertas} ofertas que están en las dos.</p>
      <p>Lo que se vende por peso (${s.porPeso}) no se compara: cada tienda lo mide distinto.</p></div>` : ""}
    ${enPC ? '<button class="btn sec2" data-publicar>Publicar para el celular</button>' : ""}
    <div class="btn-fila"><a class="btn sec2" href="../">Ir al Radar</a><button class="btn" data-cerrar>Listo</button></div></div>`;
  $("#sheet").hidden = false;
}
function cerrar() { if (!$("#sheet").hidden) { $("#sheet").hidden = true; pintar(); } }

async function actualizar() {
  try { await api("actualizar", {}); } catch (e) { aviso(e.message, 5000); return; }
  seguir();
}
async function seguir() {
  if (ocupado) return;
  ocupado = true; $("#btnActualizar").disabled = true; $("#avance").hidden = false;
  let error = null;
  for (;;) {
    let e;
    try { e = await api("estado"); } catch { error = "Se cerró el programa de la PC."; break; }
    $("#avance i").style.width = e.pct + "%"; $("#avance span").textContent = e.texto + "…";
    if (!e.corriendo) { error = e.error; break; }
    await new Promise(r => setTimeout(r, 500));
  }
  ocupado = false; $("#btnActualizar").disabled = false; $("#avance").hidden = true;
  if (error) aviso("No se actualizó y quedan los precios anteriores. " + error, 7000);
  else { await cargar(); aviso("Precios actualizados"); }
}

// ---------------------------------------------------------------- eventos
function aviso(t, ms = 2400) {
  const el = $("#toast"); el.textContent = t; el.hidden = false;
  clearTimeout(aviso.t); aviso.t = setTimeout(() => { el.hidden = true; }, ms);
}
function badges() {
  [["#badgeCompra", Object.keys(compra).length], ["#badgeParecidos", conCandidatos().length]]
    .forEach(([s, n]) => { $(s).hidden = !n; $(s).textContent = n; });
}
function pintar() {
  badges();
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  $("#vista").innerHTML = tab === "parecidos" ? vistaParecidos() : tab === "compra" ? vistaCompra() : vistaComparar();
  if (tab === "comparar" && D) pintarRes();
}
document.addEventListener("click", async e => {
  const b = e.target.closest("button,[data-cerrar]"); if (!b) return;
  const d = b.dataset;
  if (d.tab) { tab = d.tab; pintar(); window.scrollTo(0, 0); }
  else if (b.id === "btnActualizar") actualizar();
  else if (b.id === "btnAjustes" || "envios" in d) abrirAjustes();
  else if ("cerrar" in d) cerrar();
  else if (d.f) { filtro[d.f] = d.v; filtro.cuantos = 40; busqueda = null; if (d.f === "que") filtro.gana = ""; pintar(); }
  else if ("mas" in d) { filtro.cuantos += 40; pintarRes(); }
  else if ("volver" in d) { busqueda = null; filtro.q = ""; pintar(); }
  else if (d.eq) equivalencia(d.c, d.d, d.eq);
  else if (d.add) alternar(d.add);
  else if (d.cant) {
    const x = compra[d.cant], tope = Math.max(hay(x.c) ? topeDe(x.c) : 1, hay(x.d) ? topeDe(x.d) : 1);
    x.cant = Math.max(1, Math.min(tope, x.cant + +d.s)); guardarCompra(); pintar();
  }
  else if (d.modo) { modo = d.modo; guardar("modo", modo); pintar(); }
  else if (d.pasar) { compra[d.pasar].tienda = d.t; modo = "reparto"; guardar("modo", modo); guardarCompra(); pintar(); }
  else if (d.enviar) enviar(d.enviar, +d.i);
  else if ("compartir" in d) compartir();
  else if ("vaciar" in d) {
    if (confirm("¿Vaciar tu compra? (no toca los carritos de las tiendas)")) { compra = {}; modo = ""; guardar("modo", modo); guardarCompra(); pintar(); }
  }
  else if ("publicar" in d) {
    b.disabled = true; b.textContent = "Publicando…";
    try { await api("publicar", {}); aviso("Publicado: en un minuto lo ves en el celular", 4000); } catch (err) { aviso(err.message, 7000); }
    b.disabled = false; b.textContent = "Publicar para el celular";
  }
});
document.addEventListener("input", e => {
  if (e.target.id === "q") { filtro.q = e.target.value; filtro.cuantos = 40; busqueda = null; pintarRes(); }
  const k = e.target.dataset.envio;
  if (k) {
    const [t, c] = k.split("."), v = e.target.value.replace(/\D/g, "");
    envios[t][c] = v === "" ? null : +v; guardar("envios", envios);
  }
});
document.addEventListener("change", e => { if (e.target.id === "orden") { filtro.orden = e.target.value; pintarRes(); } });
document.addEventListener("submit", e => { e.preventDefault(); if (enPC && filtro.q.trim()) buscarEnTiendas(filtro.q.trim()); });
document.addEventListener("keydown", e => { if (e.key === "Escape") cerrar(); });

// Sin señal abre con lo último que se vio: usa el mismo service worker que el Radar.
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("../sw.js").catch(() => {});

(async () => {
  enPC = await detectarPC();
  $("#btnActualizar").hidden = !enPC;
  const t = new URLSearchParams(location.search).get("tab");
  if (["parecidos", "compra"].includes(t)) tab = t;
  await cargar();
  if (enPC && (await api("estado")).corriendo) seguir();
})();
