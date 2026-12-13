// Lector de extractos de cualquier banco (CSV) sin IA: detecta separador, codificación,
// columnas, formato de fechas e importes, y clasifica por palabras clave.
// Trade Republic tiene su propio lector, más preciso (extracto.js).
import { parseCSV, procesarCSV, claveComercio, bonito } from "./extracto.js";

/* ---------- lectura de archivo ---------- */

// Los bancos españoles suelen exportar en Windows-1252; si no es UTF-8 válido, se usa esa.
export async function leerArchivo(file) {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
const norm = (s) => sinTildes(s).toLowerCase().replace(/\s+/g, " ").trim();

function parseFilas(texto, delim) {
  const t = texto.replace(/^﻿/, "");
  const filas = [];
  let fila = [], campo = "", comillas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else comillas = false; }
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === delim) { fila.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      fila.push(campo); campo = "";
      if (fila.some((x) => x.trim() !== "")) filas.push(fila.map((x) => x.trim()));
      fila = [];
    } else campo += c;
  }
  if (campo !== "" || fila.length) { fila.push(campo); if (fila.some((x) => x.trim() !== "")) filas.push(fila.map((x) => x.trim())); }
  return filas;
}

// el separador es el que reparte las primeras líneas en un número parecido de columnas
function detectaSeparador(texto) {
  const lineas = texto.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim()).slice(0, 25);
  let mejor = ",", mejorPuntos = -1;
  for (const d of [";", ",", "\t", "|"]) {
    const cuentas = lineas.map((l) => parseFilas(l, d)[0]?.length || 0);
    const moda = [...cuentas].sort((a, b) => cuentas.filter((x) => x === b).length - cuentas.filter((x) => x === a).length)[0];
    const puntos = moda > 1 ? cuentas.filter((x) => x === moda).length * moda : 0;
    if (puntos > mejorPuntos) { mejorPuntos = puntos; mejor = d; }
  }
  return mejor;
}

/* ---------- importes y fechas ---------- */

export function parseImporte(raw) {
  let s = String(raw ?? "").trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/[-−–]\s*$/.test(s)) { neg = true; s = s.replace(/[-−–]\s*$/, ""); }
  s = s.replace(/[−–]/g, "-").replace(/[^0-9.,-]/g, "");
  if (s.startsWith("-")) { neg = true; s = s.slice(1); }
  if (!/\d/.test(s)) return null;
  const pc = s.lastIndexOf("."), cm = s.lastIndexOf(",");
  if (pc >= 0 && cm >= 0) {
    // el último separador es el decimal
    if (cm > pc) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (cm >= 0) {
    const despues = s.length - cm - 1;
    s = despues === 3 && (s.match(/,/g) || []).length >= 1 && s.indexOf(",") === cm && cm <= 3 ? s.replace(/,/g, "") : s.replace(/,/g, ".");
    if ((s.match(/\./g) || []).length > 1) s = s.replace(/\.(?=.*\.)/g, "");
  } else if (pc >= 0) {
    const despues = s.length - pc - 1;
    if ((s.match(/\./g) || []).length > 1 || (despues === 3 && pc <= 3)) s = s.replace(/\./g, ""); // 1.234 → 1234
  }
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

export function parseFecha(raw) {
  const s = String(raw ?? "").trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  let a, mm, d;
  if (m) { a = +m[1]; mm = +m[2]; d = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
    d = +m[1]; mm = +m[2]; a = +m[3]; if (a < 100) a += 2000; // día primero (como en España)
    if (mm > 12 && d <= 12) [d, mm] = [mm, d];
  } else return null;
  if (mm < 1 || mm > 12 || d < 1 || d > 31 || a < 1990 || a > 2100) return null;
  return `${a}-${String(mm).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/* ---------- detección de columnas ---------- */

// orden = prioridad (más arriba, mejor candidata)
const CLAVES = {
  fecha: ["operacion", "contable", "completed", "booking", "transaction date", "fecha", "date", "datum", "data", "started", "valor", "value"],
  importe: ["importe", "amount", "cantidad", "monto", "betrag"],
  cargo: ["cargo", "debe", "debit", "withdraw", "salida", "pagos"],
  abono: ["abono", "haber", "credit", "deposit", "entrada", "ingreso"],
  desc: ["concepto", "descrip", "movimiento", "detalle", "beneficiario", "payee", "merchant", "comercio", "texto", "narrative", "payment reference", "reference", "referencia", "observ", "mas datos", "comentario"],
};
const EXCLUIR_IMPORTE = ["saldo", "balance", "fee", "comision", "divisa", "currency", "moneda"];
const IDS = ["id", "transaction_id", "transaction id", "id transaccion", "n operacion", "numero de operacion", "reference id", "referencia unica"];

const puntua = (h, lista) => { const i = lista.findIndex((k) => h.includes(k)); return i < 0 ? 99 : i; };
const mejor = (cab, lista, excluir = []) => {
  let bi = null, bp = 99;
  cab.forEach((h, i) => {
    if (!h || excluir.some((x) => h.includes(x))) return;
    const p = puntua(h, lista);
    if (p < bp) { bp = p; bi = i; }
  });
  return bi;
};

function detectaMapeo(cab) {
  const h = cab.map(norm);
  const fecha = mejor(h, CLAVES.fecha, ["saldo", "balance"]);
  const importe = mejor(h, CLAVES.importe, EXCLUIR_IMPORTE);
  const cargo = importe === null ? mejor(h, CLAVES.cargo, ["saldo", "balance"]) : null;
  const abono = importe === null ? mejor(h, CLAVES.abono, ["saldo", "balance"]) : null;
  const usados = new Set([fecha, importe, cargo, abono]);
  const desc = [];
  const candidatas = h.map((x, i) => ({ i, p: puntua(x, CLAVES.desc) })).filter((c) => c.p < 99 && !usados.has(c.i) && !/saldo|balance|categor/.test(h[c.i])).sort((a, b) => a.p - b.p);
  candidatas.slice(0, 2).forEach((c) => desc.push(c.i));
  const id = h.findIndex((x) => IDS.includes(x));
  return { fecha, desc, importe, cargo, abono, id: id < 0 ? null : id };
}

const mapeoValido = (m) => m && m.fecha != null && m.desc && m.desc.length > 0 && (m.importe != null || m.cargo != null || m.abono != null);

// busca la fila de cabecera (muchos bancos ponen líneas de título antes)
function buscaCabecera(filas) {
  for (let i = 0; i < Math.min(filas.length, 40); i++) {
    const m = detectaMapeo(filas[i]);
    const celdasTexto = filas[i].filter((c) => c && !/^[\d.,\-\s/:]+$/.test(c)).length;
    if (mapeoValido(m) && celdasTexto >= 3) return { idx: i, mapeo: m };
  }
  return null;
}

const firmaDe = (cab) => cab.map(norm).join("|");

/* ---------- análisis y proceso ---------- */

export function analizar(texto, perfiles = {}) {
  // Trade Republic tiene formato propio (con códigos MCC, ids y operaciones de inversión)
  const cab0 = texto.replace(/^﻿/, "").split(/\r?\n/, 1)[0] || "";
  if (/(^|,)"?type"?(,|$)/.test(cab0) && /"?amount"?/.test(cab0) && /"?transaction_id"?/.test(cab0)) {
    return { formato: "tr", banco: "Trade Republic", ok: true };
  }
  const delim = detectaSeparador(texto);
  const filas = parseFilas(texto, delim);
  if (filas.length < 2) return { formato: "generico", ok: false, error: "No he encontrado movimientos en el archivo.", filas, delim, cabecera: [], headerIdx: 0, mapeo: {}, firma: "" };

  let headerIdx, mapeo, ok;
  const hallada = buscaCabecera(filas);
  if (hallada) { headerIdx = hallada.idx; mapeo = hallada.mapeo; ok = true; }
  else { headerIdx = 0; mapeo = { fecha: null, desc: [], importe: null, cargo: null, abono: null, id: null }; ok = false; }
  const cabecera = filas[headerIdx];
  const firma = firmaDe(cabecera);
  if (perfiles[firma] && mapeoValido(perfiles[firma])) { mapeo = perfiles[firma]; ok = true; } // lo que corregiste una vez se recuerda
  return { formato: "generico", banco: "Formato genérico", ok, delim, filas, headerIdx, cabecera, mapeo, firma };
}

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };

const quitaPrefijos = (d) =>
  d.replace(/^(COMPRA( CON)?( TARJ(ETA)?\.?)?( EN)?|PAGO( CON)? (TARJETA|MOVIL)( EN)?|TARJ\.? ?\d+|TRANSFERENCIA (A FAVOR DE|DE|A)|BIZUM (A FAVOR DE|DE)|RECIBO|ADEUDO)\s*/i, "").trim() || d;

const PALABRAS = {
  ingresoNomina: /\b(NOMINA|PAYROLL|SALARIO|SALARY)\b/,
  intereses: /\b(INTERES|INTERESES|INTEREST)\b/,
  bizum: /\bBIZUM\b/,
  traspaso: /\b(TRASPASO|TRANSFERENCIA|TRANSFER|TRF|TRASP)\b/,
  inversion: /\b(TRADE REPUBLIC|DEGIRO|MYINVESTOR|INDEXA|ETORO|BINANCE|COINBASE|KRAKEN|INTERACTIVE BROKERS|XTB|BROKER|FONDO DE INVERSION|APORTACION)\b/,
  ocio: /\b(RESTAURANTE?|BAR|CAFE|CAFETERIA|CERVECERIA|TABERNA|PIZZ\w*|BURGER|MCDONALD\w*|KFC|TELEPIZZA|GLOVO|UBER EATS|JUST EAT|CINE\w*|NETFLIX|SPOTIFY|HBO|DISNEY|STEAM|PLAYSTATION|NINTENDO|TEATRO|CONCIERTO|TICKETMASTER|DISCOTECA|PUB|COPAS|SUSHI|KEBAB|HELADERIA|PANADERIA|PASTELERIA)\b/,
  salud: /\b(FARMACIA|GIMNASIO|GYM|FISIO\w*|DENTISTA|CLINICA|HOSPITAL|OPTICA|PODOLOG\w*|SANITAS|ADESLAS)\b/,
  ropa: /\b(ZARA|H&M|HM|PULL ?& ?BEAR|BERSHKA|STRADIVARIUS|MASSIMO DUTTI|MANGO|PRIMARK|NIKE|ADIDAS|UNIQLO|DECATHLON|SPRINTER|FOOT LOCKER)\b/,
  varios: /\b(MERCADONA|CARREFOUR|LIDL|DIA|ALDI|EROSKI|ALCAMPO|SUPERMERCADO|REPSOL|CEPSA|GASOLINERA|BP|SHELL|GALP|RENFE|METRO|EMT|CABIFY|UBER|BOLT|PARKING|PEAJE|AMAZON|ALIEXPRESS|CORREOS|MOVISTAR|VODAFONE|ORANGE|IBERDROLA|ENDESA|NATURGY|COMISION|SEGURO|ALQUILER|IKEA|LEROY MERLIN|EL CORTE INGLES|BIZKAIA|APPLE|GOOGLE)\b/,
};

function clasificaGenerico(f, reglas) {
  const nombre = bonito(quitaPrefijos(f.desc).replace(/^\d+\s+/, ""));
  const clave = claveComercio(quitaPrefijos(f.desc));
  const up = ` ${sinTildes(f.desc).toUpperCase()} `;
  const tipo = f.importe < 0 ? "gasto" : "ingreso";
  const base = { id: f.id, fecha: f.fecha, importe: f.importe, nombre, tipoCsv: "", mcc: "", clave };

  const r = reglas[clave];
  if (r && r.accion === "ignorar") return { ...base, estado: "ignorar", etiqueta: "Ignorado (regla)" };
  if (r && r.accion === "categoria" && r.tipo === tipo) {
    return { ...base, estado: "importar", categoria: r.categoria, nota: nombre, ...(tipo === "ingreso" && r.categoria === "Bizum" ? { compensa: "Ocio" } : {}) };
  }
  if (PALABRAS.inversion.test(up)) return { ...base, estado: "inversion", etiqueta: "Inversión" };

  if (tipo === "ingreso") {
    if (PALABRAS.ingresoNomina.test(up)) return { ...base, estado: "importar", categoria: "Nómina", nota: nombre };
    if (PALABRAS.intereses.test(up)) return { ...base, estado: "importar", categoria: "Otros ingresos", nota: nombre };
    if (PALABRAS.bizum.test(up)) return { ...base, estado: "importar", categoria: "Bizum", nota: nombre, compensa: "Ocio" };
    return { ...base, estado: "duda", etiqueta: "Por decidir" };
  }
  if (PALABRAS.bizum.test(up) || PALABRAS.traspaso.test(up)) return { ...base, estado: "duda", etiqueta: "Por decidir" };
  for (const cat of ["ocio", "salud", "ropa", "varios"]) {
    if (PALABRAS[cat].test(up)) return { ...base, estado: "importar", categoria: { ocio: "Ocio", salud: "Salud", ropa: "Ropa", varios: "Varios" }[cat], nota: nombre };
  }
  return { ...base, estado: "duda", etiqueta: "Por decidir" };
}

const esManual = (m) => !String(m.id).startsWith("tr-") && !String(m.id).startsWith("inv-");

// opciones: { invertir } cambia el signo de todos los importes (algunas tarjetas listan los gastos en positivo)
export function procesarGenerico(an, reglas, vistos, existentes = [], opciones = {}) {
  const { filas, headerIdx, mapeo } = an;
  const cuerpo = filas.slice(headerIdx + 1);
  const crudos = [];
  let omitidas = 0;
  for (const fila of cuerpo) {
    const fecha = parseFecha(fila[mapeo.fecha]);
    let importe = null;
    if (mapeo.importe != null) importe = parseImporte(fila[mapeo.importe]);
    else {
      const c = mapeo.cargo != null ? parseImporte(fila[mapeo.cargo]) : null;
      const a = mapeo.abono != null ? parseImporte(fila[mapeo.abono]) : null;
      if (c != null || a != null) importe = Math.abs(a || 0) - Math.abs(c || 0);
    }
    const desc = mapeo.desc.map((i) => (fila[i] || "").trim()).filter(Boolean).join(" ").replace(/\s+/g, " ");
    if (!fecha || importe == null || Math.abs(importe) < 0.005) { omitidas++; continue; }
    crudos.push({ fecha, importe, desc: desc || "Sin concepto", idCol: mapeo.id != null ? (fila[mapeo.id] || "").trim() : "" });
  }
  const todoPositivo = mapeo.importe != null && crudos.length >= 3 && crudos.every((c) => c.importe > 0);
  const invertir = opciones.invertir !== undefined ? opciones.invertir : todoPositivo;
  const vistosAqui = new Set();
  const ocurrencias = {};
  const manuales = existentes.filter(esManual).map((m) => ({ ...m, usado: false }));

  const items = crudos.map((c) => {
    const importe = invertir ? -c.importe : c.importe;
    const k = `${c.fecha}|${importe.toFixed(2)}|${sinTildes(c.desc).toUpperCase()}`;
    ocurrencias[k] = (ocurrencias[k] || 0) + 1; // dos pagos idénticos el mismo día siguen siendo distintos
    const id = c.idCol ? "b" + hash(c.idCol) : "g" + hash(k) + "-" + ocurrencias[k];
    let it = clasificaGenerico({ id, fecha: c.fecha, importe, desc: c.desc }, reglas);
    if (vistos.has(id) || vistosAqui.has(id)) return { ...it, estado: "duplicado", etiqueta: "Duplicado", categoria: undefined };
    vistosAqui.add(id);
    if (it.estado === "importar") {
      const tipo = importe < 0 ? "gasto" : "ingreso";
      const igual = manuales.find((m) => !m.usado && m.tipo === tipo && m.fecha === it.fecha && Math.abs(m.importe - Math.abs(importe)) < 0.005);
      if (igual) { igual.usado = true; return { ...it, estado: "duplicado", etiqueta: "Posible duplicado (ya lo apuntaste)" }; }
    }
    return it;
  });
  items.sort((a, b) => b.fecha.localeCompare(a.fecha));
  return { filas: crudos.length, items, banco: an.banco, omitidas, todoPositivo, invertir };
}

// punto de entrada único
export function procesarExtracto(texto, an, reglas, vistos, existentes, opciones = {}) {
  if (an.formato === "tr") {
    const r = procesarCSV(texto, reglas, vistos, existentes);
    return { ...r, banco: "Trade Republic", omitidas: 0, todoPositivo: false, invertir: false };
  }
  return procesarGenerico(an, reglas, vistos, existentes, opciones);
}

export const mapeoEsValido = mapeoValido;
export { firmaDe };
