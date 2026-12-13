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

export const bonito = (s) =>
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
  BUY: "Compra de fondo",
  BENEFITS_SAVEBACK: "Saveback",
};
export const tipoLegible = (t) => (t ? TIPO_LEGIBLE[t] || t : "Movimiento");

// Cada fila del CSV se convierte en un "movimiento del extracto" con un estado:
//   importar  -> se añadirá como gasto o ingreso (con su categoría)
//   inversion -> compra de fondos o saveback: se descarta (las aportaciones las apuntas tú)
//   duplicado -> ya importado antes o ya apuntado a mano: se descarta
//   ignorar   -> no cuenta (por ejemplo, traspasos entre tus cuentas)
//   duda      -> hay que decidir qué es antes de confirmar
function diaAntes(f) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || "");
  if (!m) return f;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] - 1));
  return d.toISOString().slice(0, 10);
}

export function clasificarFila(f, reglas = {}, idx = 0) {
  const neto = num(f.amount) + num(f.fee) + num(f.tax); // lo que realmente se mueve en efectivo
  const fechaCsv = f.date || (f.datetime || "").slice(0, 10);
  // Trade Republic fecha los gastos un día más tarde de cuando se hicieron: se apuntan el día anterior
  const fecha = neto < 0 ? diaAntes(fechaCsv) : fechaCsv;
  const id = f.transaction_id || `sin-id-${idx}-${fecha}-${neto}`;
  const nombreBruto = f.counterparty_name || f.name || f.description || "Sin concepto";
  const clave = claveComercio(nombreBruto);
  const nombre = bonito(nombreBruto);
  const base = { id, fecha, importe: neto, nombre, tipoCsv: f.type, mcc: f.mcc_code || "", clave };
  const tipo = neto < 0 ? "gasto" : "ingreso";

  if (f.category === "TRADING") return { ...base, estado: "inversion", etiqueta: "Inversión" };
  if (f.type === "BENEFITS_SAVEBACK") return { ...base, estado: "inversion", etiqueta: "Saveback" };

  if (f.type === "INTEREST_PAYMENT") {
    return { ...base, estado: "importar", categoria: "Otros ingresos", nombre: "Intereses Trade Republic", nota: "" };
  }

  const r = reglas[clave];
  if (r && r.accion === "ignorar") return { ...base, estado: "ignorar", etiqueta: "Ignorado (regla)" };
  if (r && r.accion === "categoria" && r.tipo === tipo) {
    return {
      ...base, estado: "importar", categoria: r.categoria, nota: "",
      ...(tipo === "ingreso" && r.categoria === "Bizum" ? { compensa: "Ocio" } : {}),
    };
  }

  if (f.type === "CARD_TRANSACTION" && neto < 0) {
    const cat = categoriaPorMCC(f.mcc_code);
    if (cat) return { ...base, estado: "importar", categoria: cat, nota: "" };
  }

  return { ...base, estado: "duda", etiqueta: "Por decidir" };
}

/* ---------- proceso completo ---------- */

const esManual = (m) => !String(m.id).startsWith("tr-") && !String(m.id).startsWith("inv-");

export function procesarCSV(texto, reglas, vistos, existentes = []) {
  const filas = parseCSV(texto);
  if (!filas.length || !("type" in filas[0]) || !("amount" in filas[0]) || !("transaction_id" in filas[0])) {
    throw new Error("Este archivo no parece un extracto CSV de Trade Republic.");
  }
  const vistosAqui = new Set();
  // movimientos apuntados a mano: cada uno solo puede ser "el mismo" que una fila del extracto
  const manuales = existentes.filter(esManual).map((m) => ({ ...m, usado: false }));

  const items = filas.map((f, idx) => {
    const it = clasificarFila(f, reglas, idx);
    if (vistos.has(it.id) || vistosAqui.has(it.id)) {
      return { ...it, estado: "duplicado", etiqueta: "Duplicado" };
    }
    vistosAqui.add(it.id);
    if (it.estado === "importar") {
      const tipo = it.importe < 0 ? "gasto" : "ingreso";
      const igual = manuales.find(
        (m) => !m.usado && m.tipo === tipo && m.fecha === it.fecha && Math.abs(m.importe - Math.abs(it.importe)) < 0.005
      );
      if (igual) {
        igual.usado = true;
        return { ...it, estado: "duplicado", etiqueta: "Posible duplicado (ya lo apuntaste)" };
      }
    }
    return it;
  });

  // el orden del CSV es cronológico: se muestra del más reciente al más antiguo
  items.reverse();
  items.sort((a, b) => b.fecha.localeCompare(a.fecha));
  return { filas: filas.length, items };
}

export function contar(items) {
  const c = { importar: 0, duda: 0, inversion: 0, duplicado: 0, ignorar: 0 };
  items.forEach((i) => (c[i.estado] = (c[i.estado] || 0) + 1));
  return c;
}
