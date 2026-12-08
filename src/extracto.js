// Lector de extractos de Trade Republic (CSV). Sin IA: reglas + códigos MCC.
// No contiene datos personales: las reglas aprendidas se guardan solo en el dispositivo.

/* ---------- CSV ---------- */

export function parseCSV(texto) {
  const t = texto.replace(/^﻿/, "");
  const filas = [];
  let fila = [], campo = "", comillas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"') {
        if (t[i + 1] === '"') { campo += '"'; i++; } else comillas = false;
      } else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === ",") { fila.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      fila.push(campo); campo = "";
      if (fila.some((x) => x !== "")) filas.push(fila);
      fila = [];
    } else campo += c;
  }
  if (campo !== "" || fila.length) {
    fila.push(campo);
    if (fila.some((x) => x !== "")) filas.push(fila);
  }
  if (filas.length < 2) return [];
  const cab = filas[0].map((h) => h.trim());
  return filas.slice(1).map((f) => Object.fromEntries(cab.map((h, i) => [h, (f[i] ?? "").trim()])));
}

/* ---------- utilidades ---------- */

const num = (s) => {
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

// clave estable de un comercio o persona: mayúsculas, sin números ni símbolos
export function claveComercio(nombre) {
  return String(nombre || "")
    .toUpperCase()
    .replace(/[0-9]+/g, " ")
    .replace(/[^A-ZÁÉÍÓÚÜÑ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const bonito = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/(^|[\s(/])([a-záéíóúüñ])/g, (_, a, b) => a + b.toUpperCase())
    .trim();

/* ---------- categoría según el código MCC del comercio ---------- */

const enRango = (n, a, b) => n >= a && n <= b;

export function categoriaPorMCC(mcc) {
  const n = parseInt(mcc, 10);
  if (!n) return null;
  // restauración y ocio
  if (enRango(n, 5811, 5814) || enRango(n, 7800, 7999) && n !== 7997 || n === 5815 || n === 5816 || n === 5817) return "Ocio";
  // salud y deporte
  if (n === 5912 || n === 7997 || n === 5122 || enRango(n, 8011, 8099) || n === 5975 || n === 5976 || n === 5047) return "Salud";
  // ropa
  if (enRango(n, 5611, 5699) || n === 5948 || n === 7296) return "Ropa";
  // día a día (todo lo demás conocido)
  if (
    enRango(n, 5411, 5499) || n === 5541 || n === 5542 || enRango(n, 4111, 4131) || n === 4784 || n === 4789 ||
    enRango(n, 7512, 7523) || n === 7230 || n === 7298 || enRango(n, 5942, 5947) || n === 5818 ||
    n === 5734 || n === 5733 || n === 7372 || enRango(n, 5200, 5399) || n === 9399 || n === 4814 || n === 4899 ||
    n === 4900
  ) return "Varios";
  return null;
}

/* ---------- clasificación de una fila ---------- */

const TIPO_LEGIBLE = {
  CARD_TRANSACTION: "Pago con tarjeta",
  TRANSFER_INSTANT_OUTBOUND: "Transferencia enviada",
  TRANSFER_INSTANT_INBOUND: "Transferencia recibida",
  INTEREST_PAYMENT: "Intereses",
};
export const tipoLegible = (t) => TIPO_LEGIBLE[t] || t;

export function clasificarFila(f, reglas = {}) {
  const id = f.transaction_id;
  const neto = num(f.amount) + num(f.fee) + num(f.tax); // lo que realmente se mueve en efectivo
  const fecha = f.date || (f.datetime || "").slice(0, 10);
  const nombre = f.counterparty_name || f.name || f.description || "Sin concepto";
  const clave = claveComercio(nombre);

  // inversión: las aportaciones las apuntas tú a mano
  if (f.category === "TRADING") return { accion: "ignorar", motivo: "inversion", id };
  if (f.type === "BENEFITS_SAVEBACK") return { accion: "ignorar", motivo: "saveback", id };

  // intereses de la cuenta
  if (f.type === "INTEREST_PAYMENT") {
    return {
      accion: "auto", id,
      mov: { id: "tr-" + id, fecha, importe: Math.abs(neto), tipo: "ingreso", categoria: "Otros ingresos", nota: "Intereses Trade Republic" },
    };
  }

  // reglas aprendidas (comercios y personas)
  const r = reglas[clave];
  if (r && r.accion === "ignorar") return { accion: "ignorar", motivo: "regla", id };
  if (r && r.accion === "categoria") {
    const tipo = neto < 0 ? "gasto" : "ingreso";
    if (r.tipo === tipo) {
      return {
        accion: "auto", id,
        mov: {
          id: "tr-" + id, fecha, importe: Math.abs(neto), tipo, categoria: r.categoria, nota: bonito(nombre), comercio: clave,
          ...(tipo === "ingreso" && r.categoria === "Bizum" ? { compensa: "Ocio" } : {}),
        },
      };
    }
  }

  // pagos con tarjeta: categoría por código MCC
  if (f.type === "CARD_TRANSACTION" && neto < 0) {
    const cat = categoriaPorMCC(f.mcc_code);
    if (cat) {
      return {
        accion: "auto", id,
        mov: { id: "tr-" + id, fecha, importe: Math.abs(neto), tipo: "gasto", categoria: cat, nota: bonito(nombre), comercio: clave },
      };
    }
  }

  // todo lo demás, a revisar
  return { accion: "duda", id, item: { id, fecha, importe: neto, nombre: bonito(nombre), tipoCsv: f.type, mcc: f.mcc_code || "", clave } };
}

/* ---------- proceso completo ---------- */

export function procesarCSV(texto, reglas, vistos) {
  const filas = parseCSV(texto);
  if (!filas.length || !("type" in filas[0]) || !("amount" in filas[0]) || !("transaction_id" in filas[0])) {
    throw new Error("Este archivo no parece un extracto CSV de Trade Republic.");
  }
  const res = {
    filas: filas.length, auto: [], dudas: [], ids: [],
    ignorados: { inversion: 0, saveback: 0, regla: 0 }, duplicados: 0,
  };
  const vistosAqui = new Set();
  for (const f of filas) {
    const id = f.transaction_id;
    if (!id) continue;
    if (vistos.has(id) || vistosAqui.has(id)) { res.duplicados++; continue; }
    vistosAqui.add(id);
    const c = clasificarFila(f, reglas);
    res.ids.push(id);
    if (c.accion === "ignorar") res.ignorados[c.motivo]++;
    else if (c.accion === "auto") res.auto.push(c.mov);
    else res.dudas.push(c.item);
  }
  res.auto.sort((a, b) => b.fecha.localeCompare(a.fecha));
  res.dudas.sort((a, b) => b.fecha.localeCompare(a.fecha));
  return res;
}
