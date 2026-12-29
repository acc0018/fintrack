import { useState, useEffect, useMemo, useRef } from "react";
import { tipoLegible, contar } from "./extracto.js";
import { leerArchivo, analizar, procesarExtracto, mapeoEsValido, parseFecha, parseImporte } from "./formatos.js";

/* ---------- constantes y utilidades ---------- */

const BASE_CATS = [
  { n: "Novia", e: "❤️", c: "#ff6b81" },
  { n: "Ocio", e: "🎬", c: "#7c5cff" },
  { n: "Salud", e: "💪", c: "#3ddc97" },
  { n: "Ropa", e: "👕", c: "#ffb347" },
  { n: "Varios", e: "✨", c: "#8d93b8" },
];
const BASE_INGRESO = [
  { n: "Nómina", e: "💼", c: "#3ddc97" },
  { n: "Bizum", e: "🤝", c: "#f06bd9" },
  { n: "Otros ingresos", e: "💰", c: "#38d6c4" },
];
const BASE_INVERSION = { n: "Inversión", e: "📈", c: "#4b9bff" };

// "n" es la clave interna (no cambia nunca, así los datos antiguos siguen valiendo);
// "nombre" y "e" son lo que se ve y se puede personalizar en Ajustes.
const conEt = (c, et) => ({ ...c, nombre: et[c.n]?.n || c.n, e: et[c.n]?.e || c.e });
let CATS, INGRESO_CATS, CAT_INVERSION;
function aplicarEtiquetas(et = {}, extras = [], borradas = []) {
  const ext = (t) => extras.filter((x) => x.tipo === t).map((x) => ({ n: x.n, nombre: x.nombre, e: x.e, c: x.c, custom: true }));
  const vivas = (l) => l.filter((c) => !borradas.includes(c.n)).map((c) => conEt(c, et));
  CATS = [...vivas(BASE_CATS), ...ext("gasto")];
  INGRESO_CATS = [...vivas(BASE_INGRESO), ...ext("ingreso")];
  CAT_INVERSION = conEt(BASE_INVERSION, et);
}
aplicarEtiquetas();
const catOf = (n) => [...CATS, CAT_INVERSION, ...INGRESO_CATS].find((c) => c.n === n) || CATS.find((c) => c.n === "Varios") || CATS[CATS.length - 1];
// categoría general a la que van a parar los movimientos cuyo tipo de categoría ya no existe
const fallbackDe = (tipo, lista) => {
  const l = lista || (tipo === "ingreso" ? INGRESO_CATS : CATS);
  return (l.find((c) => c.n === (tipo === "ingreso" ? "Otros ingresos" : "Varios")) || l[l.length - 1]).n;
};
const catValida = (n, tipo) => {
  if (tipo !== "ingreso" && n === CAT_INVERSION.n) return n;
  const l = tipo === "ingreso" ? INGRESO_CATS : CATS;
  return l.some((c) => c.n === n) ? n : fallbackDe(tipo);
};
const nCat = (n) => catOf(n).nombre;
const esIngreso = (m) => m.tipo === "ingreso";

// Para los totales de gasto: los Bizum restan de la categoría que compensan
// y las aportaciones a inversión no cuentan como gasto.
const paraAnalitica = (movs) =>
  movs.flatMap((m) => {
    if (esIngreso(m)) {
      return m.categoria === "Bizum" ? [{ ...m, tipo: "gasto", importe: -m.importe, categoria: catValida(m.compensa || "Ocio", "gasto") }] : [];
    }
    return m.categoria === CAT_INVERSION.n ? [] : [m];
  });

const TIPOS_INV = ["Fondo indexado", "ETF", "Acciones", "Cripto", "Otro"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const eur = (n) =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(n || 0);
const eur0 = (n) =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n || 0);

const hoy = () => new Date().toISOString().slice(0, 10);
const fechaLarga = (f) =>
  new Date(f + "T00:00:00").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
const fechaCorta = (f) =>
  new Date(f + "T00:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");
const nombreMes = (y, m) =>
  new Date(y, m, 1).toLocaleDateString("es-ES", { month: "long", year: "numeric" });

function useLocal(key, inicial) {
  const [v, setV] = useState(() => {
    try {
      const g = localStorage.getItem(key);
      return g ? JSON.parse(g) : inicial;
    } catch {
      return inicial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {}
  }, [key, v]);
  return [v, setV];
}

const sumPorCategoria = (lista) => {
  const m = {};
  lista.forEach((g) => (m[g.categoria] = (m[g.categoria] || 0) + g.importe));
  return Object.entries(m)
    .map(([n, total]) => ({ n, total }))
    .filter((d) => d.total > 0.005)
    .sort((a, b) => b.total - a.total);
};

// mes anterior y media de gasto del año (sin contar el mes mostrado, para no desvirtuarla)
function statsMes(gastos, y, m) {
  const k = (yy, mm) => `${yy}-${String(mm + 1).padStart(2, "0")}`;
  const tot = (key) => gastos.filter((g) => g.fecha.startsWith(key)).reduce((s, g) => s + g.importe, 0);
  const f = new Date(y, m - 1, 1);
  const prev = tot(k(f.getFullYear(), f.getMonth()));
  const otros = Array.from({ length: 12 }, (_, i) => i).filter((i) => i !== m).map((i) => tot(k(y, i))).filter((t) => t > 0.005);
  return { prev, media: otros.length ? otros.reduce((a, b) => a + b, 0) / otros.length : null };
}

function niceMax(v) {
  if (v <= 0) return 10;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
const marca = (v) => (v >= 1000 ? (v / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 }) + "k" : v.toLocaleString("es-ES", { maximumFractionDigits: 1 })) + "€";

// barras con eje vertical (en euros) y líneas de guía
function BarrasEje({ valores, etiquetas, actual, dias }) {
  const tope = niceMax(Math.max(...valores, 0));
  const marcas = [tope, tope / 2, 0];
  return (
    <div className={"ch " + (dias ? "dias" : "")}>
      <div className="yaxis">
        {marcas.map((v) => <span key={v} style={{ bottom: `${(v / tope) * 100}%` }}>{marca(v)}</span>)}
      </div>
      <div className="plot">
        {marcas.map((v) => <u key={v} style={{ bottom: `${(v / tope) * 100}%` }} />)}
        <div className="cols">
          {valores.map((v, i) => (
            <div key={i} className={"col " + (actual === i ? "cur" : "")}><i style={{ height: `${(v / tope) * 100}%` }} /></div>
          ))}
        </div>
      </div>
      <div className="xl">
        {etiquetas.map((t, i) => <span key={i}><em>{t}</em></span>)}
      </div>
    </div>
  );
}

function HeroSide({ a, b }) {
  return (
    <div className="hero-side">
      {[a, b].map(([t, v], i) => (
        <div key={i}><small>{t}</small><b>{v}</b></div>
      ))}
    </div>
  );
}

/* ---------- iconos ---------- */
const I = {
  eye: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" />
    </svg>
  ),
  eyeOff: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" /><circle cx="12" cy="12" r="3" /><path d="M3 3l18 18" />
    </svg>
  ),
  home: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" />
    </svg>
  ),
  plus: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" />
    </svg>
  ),
  chart: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" />
    </svg>
  ),
  gear: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  ),
  list: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 6h13M8 12h13M8 18h13" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" />
    </svg>
  ),
};

/* ---------- componentes pequeños ---------- */

function Donut({ datos, total }) {
  const r = 38, C = 2 * Math.PI * r;
  let acc = 0;
  return (
    <svg viewBox="0 0 100 100" width="130" height="130" style={{ flex: "none" }}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--card2)" strokeWidth="14" />
      {datos.map((d) => {
        const len = (d.total / total) * C;
        const el = (
          <circle
            key={d.n}
            cx="50" cy="50" r={r} fill="none" stroke={catOf(d.n).c} strokeWidth="14"
            strokeDasharray={`${Math.max(len - 1.5, 0.1)} ${C}`}
            strokeDashoffset={-acc}
            transform="rotate(-90 50 50)"
          />
        );
        acc += len;
        return el;
      })}
      <text x="50" y="48" textAnchor="middle" fill="var(--muted)" fontSize="7">Total</text>
      <text x="50" y="59" textAnchor="middle" fill="var(--text)" fontSize="10" fontWeight="700">{eur0(total)}</text>
    </svg>
  );
}

function FilaGasto({ g, onOpen, conFecha, sel }) {
  const c = catOf(g.categoria);
  return (
    <div className={"row click " + (sel ? "selec" : "")} role="button" onClick={() => onOpen && onOpen(g)}>
      {sel !== undefined && <div className={"cbox " + (sel ? "on" : "")}>{sel ? "✓" : ""}</div>}
      <div className="ico" style={{ background: c.c + "26" }}>{c.e}</div>
      <div className="mid">
        <div className="t">{g.titulo || g.nota || nCat(g.categoria)}</div>
        <div className="s">{g.categoria === "Bizum" && g.compensa ? `${nCat("Bizum")} · compensa ${nCat(catValida(g.compensa || "Ocio", "gasto"))}` : nCat(g.categoria)}{g.titulo && g.nota ? ` · ${g.nota}` : ""}{conFecha && ` · ${fechaCorta(g.fecha)}`}</div>
      </div>
      <div className={"amt " + (esIngreso(g) ? "pos" : "")}>{esIngreso(g) ? "+" : "−"}{eur(g.importe)}</div>
    </div>
  );
}

/* ---------- ventana de detalle / edición ---------- */

function DetalleGasto({ gasto, onClose, onSave, onDelete }) {
  const [importe, setImporte] = useState(String(gasto.importe).replace(".", ","));
  const lista = esIngreso(gasto) ? INGRESO_CATS : gasto.categoria === CAT_INVERSION.n ? [CAT_INVERSION] : CATS;
  const [compensa, setCompensa] = useState(catValida(gasto.compensa || "Ocio", "gasto"));
  const [categoria, setCategoria] = useState(catValida(gasto.categoria, gasto.tipo));
  const [fecha, setFecha] = useState(gasto.fecha);
  const [titulo, setTitulo] = useState(gasto.titulo || "");
  const [nota, setNota] = useState(gasto.nota || "");
  const [confirmar, setConfirmar] = useState(false);
  const c = catOf(categoria);
  const n = parseFloat(String(importe).replace(",", "."));

  function guardar(e) {
    e.preventDefault();
    if (!n || n <= 0 || !fecha) return;
    onSave({ ...gasto, importe: n, categoria, fecha, titulo: titulo.trim(), nota: nota.trim(), compensa: esIngreso(gasto) && categoria === "Bizum" ? compensa : undefined });
  }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={guardar}>
        <div className="sheet-head">
          <div className="ico" style={{ background: c.c + "26", width: 52, height: 52, fontSize: 26 }}>{c.e}</div>
          <div>
            <input className="titulo-edit" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={esIngreso(gasto) ? "Título del ingreso" : "Título del gasto"} aria-label="Título" />
            <div className="s" style={{ color: "var(--muted)", fontSize: 13, marginTop: 2 }}>{fechaLarga(fecha)}</div>
          </div>
        </div>

        <label className="field"><span>Importe (€)</span>
          <input inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} />
        </label>
        <div className="field"><span>Categoría</span>
          <div className="chips" style={{ marginBottom: 0 }}>
            {lista.map((x) => (
              <button type="button" key={x.n} className={"chip " + (categoria === x.n ? "on" : "")} onClick={() => setCategoria(x.n)}>
                {x.e} {x.nombre}
              </button>
            ))}
          </div>
        </div>
        {esIngreso(gasto) && categoria === "Bizum" && (
          <div className="field"><span>¿Qué gasto compensa?</span>
            <div className="chips" style={{ marginBottom: 0 }}>
              {CATS.map((x) => (
                <button type="button" key={x.n} className={"chip " + (compensa === x.n ? "on" : "")} onClick={() => setCompensa(x.n)}>
                  {x.e} {x.nombre}
                </button>
              ))}
            </div>
          </div>
        )}
        <label className="field"><span>Fecha</span>
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>
        <label className="field"><span>Nota</span>
          <input placeholder="Sin nota" value={nota} onChange={(e) => setNota(e.target.value)} />
        </label>

        <button className="btn" disabled={!n || n <= 0 || !fecha}>Guardar cambios</button>
        {!confirmar ? (
          <button type="button" className="btn danger" style={{ marginTop: 10 }} onClick={() => setConfirmar(true)}>Eliminar movimiento</button>
        ) : (
          <button type="button" className="btn danger" style={{ marginTop: 10 }} onClick={() => onDelete(gasto.id)}>¿Seguro? Pulsa para eliminar</button>
        )}
        <button type="button" className="btn ghost" style={{ marginTop: 10 }} onClick={onClose}>Cancelar</button>
      </form>
    </div>
  );
}

/* ---------- pestaña INICIO ---------- */

function Inicio({ movs, inversiones, irA, abrir, patrimonio, visible, onOjo, onCartera, onReporte }) {
  const gastos = paraAnalitica(movs);
  const now = new Date();
  const key = now.toISOString().slice(0, 7);
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 7);

  const delMes = gastos.filter((g) => g.fecha.startsWith(key));
  const total = delMes.reduce((s, g) => s + g.importe, 0);
  const totalPrev = gastos.filter((g) => g.fecha.startsWith(prev)).reduce((s, g) => s + g.importe, 0);
  const st = statsMes(gastos, now.getFullYear(), now.getMonth());
  const diff = totalPrev ? ((total - totalPrev) / totalPrev) * 100 : null;
  const porCat = sumPorCategoria(delMes);
  const totalCat = porCat.reduce((s, d) => s + d.total, 0);

  const invertido = inversiones.reduce((s, i) => s + i.invertido, 0);
  const valor = inversiones.reduce((s, i) => s + i.valor, 0);
  const rent = invertido ? ((valor - invertido) / invertido) * 100 : 0;

  return (
    <div className="screen">
      <div className="head-row">
        <div style={{ minWidth: 0 }} />
        <button className="btn-top" onClick={onReporte}>📊 Reporte</button>
      </div>

      <div className="hero split">
        <div>
          <div className="label">Gastado en {nombreMes(now.getFullYear(), now.getMonth())}</div>
          <div className="big">{eur(total)}</div>
          {diff !== null ? (
            <span className="pill">{diff >= 0 ? "▲" : "▼"} {Math.abs(diff).toFixed(0)}% vs. mes anterior</span>
          ) : (
            <span className="pill">Sin datos del mes anterior</span>
          )}
        </div>
        <HeroSide a={["Mes pasado", eur0(st.prev)]} b={[`Media ${now.getFullYear()}`, st.media === null ? "—" : eur0(st.media)]} />
      </div>

      <div className="grid2">
        <div className="card stat cartera" role="button" onClick={onCartera}>
          <div className="k">Cartera</div>
          <button className="eye" onClick={(e) => { e.stopPropagation(); onOjo(); }} aria-label={visible ? "Ocultar dinero" : "Mostrar dinero"}>
            {visible ? I.eye : I.eyeOff}
          </button>
          <div className="v">{visible ? eur(patrimonio) : "****** €"}</div>
        </div>
        <div className="card stat">
          <div className="k">Rentabilidad</div>
          <div className={"v " + (rent >= 0 ? "pos" : "neg")}>{rent >= 0 ? "+" : ""}{rent.toFixed(1)}%</div>
        </div>
      </div>

      <h2>Por categoría</h2>
      <div className="card">
        {porCat.length === 0 ? (
          <div className="empty">Aún no hay gastos este mes.<br />Añade el primero desde la pestaña “Añadir”.</div>
        ) : (
          <div className="donut-wrap">
            <Donut datos={porCat} total={totalCat} />
            <div className="legend">
              {porCat.slice(0, 5).map((d) => (
                <div key={d.n}>
                  <span className="dot" style={{ background: catOf(d.n).c }} />
                  <span className="n">
                    {nCat(d.n)}
                    <small>{((d.total / totalCat) * 100).toFixed(0)}%</small>
                  </span>
                  <span className="e">{eur(d.total)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <h2>Últimos movimientos</h2>
      <div className="card">
        {movs.length === 0 ? (
          <div className="empty">Nada por aquí todavía</div>
        ) : (
          movs.slice(0, 5).map((g) => <FilaGasto key={g.id} g={g} onOpen={abrir} conFecha />)
        )}
      </div>
      {movs.length > 5 && (
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => irA("gastos")}>Ver todos</button>
      )}
    </div>
  );
}

/* ---------- pestaña AÑADIR ---------- */

function Anadir({ anadirGastos, irA, reglas, vistos, movs, borrador, setBorrador, onConfirmar, abrirItem, perfiles, guardarPerfil }) {
  const [modo, setModo] = useState(borrador ? "extracto" : "manual");
  const [importe, setImporte] = useState("");
  const [categoria, setCategoria] = useState(CATS[0].n);
  const [tipo, setTipo] = useState("gasto");
  const [compensa, setCompensa] = useState("Ocio");
  const listaCats = tipo === "ingreso" ? INGRESO_CATS : CATS;
  const cambiarTipo = (t) => {
    setTipo(t);
    setCategoria(t === "ingreso" ? INGRESO_CATS[0].n : CATS[0].n);
  };
  const [fecha, setFecha] = useState(hoy());
  const [titulo, setTitulo] = useState("");
  const [nota, setNota] = useState("");
  const [ok, setOk] = useState(false);

  function guardarManual(e) {
    e.preventDefault();
    const n = parseFloat(String(importe).replace(",", "."));
    if (!n || n <= 0) return;
    anadirGastos([{ fecha, importe: n, categoria, titulo: titulo.trim(), nota: nota.trim(), tipo, ...(tipo === "ingreso" && categoria === "Bizum" ? { compensa } : {}) }]);
    setImporte(""); setTitulo(""); setNota(""); setOk(true);
    setTimeout(() => setOk(false), 1800);
  }

  return (
    <div className="screen">
      <h1>Añadir movimiento</h1>
      <p className="sub">Manualmente o desde un extracto del banco</p>

      <div className="seg">
        <button className={modo === "manual" ? "on" : ""} onClick={() => setModo("manual")}>✍️ Manual</button>
        <button className={modo === "extracto" ? "on" : ""} onClick={() => setModo("extracto")}>📄 Extracto</button>
      </div>

      {modo === "manual" && (
        <form onSubmit={guardarManual}>
          <div className="card">
            <input className="titulo-edit" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={tipo === "gasto" ? "Título del gasto" : "Título del ingreso"} aria-label="Título" style={{ marginBottom: 10 }} />
            <div className="seg" style={{ marginBottom: 6 }}>
              <button type="button" className={tipo === "gasto" ? "on" : ""} onClick={() => cambiarTipo("gasto")}>Gasto</button>
              <button type="button" className={tipo === "ingreso" ? "on" : ""} onClick={() => cambiarTipo("ingreso")}>Ingreso</button>
            </div>
            <input
              className="amount-input" inputMode="decimal" placeholder="0,00 €"
              value={importe} onChange={(e) => setImporte(e.target.value)}
            />
            <div className="chips" style={{ marginBottom: 6 }}>
              {listaCats.map((c) => (
                <button type="button" key={c.n} className={"chip " + (categoria === c.n ? "on" : "")} onClick={() => setCategoria(c.n)}>
                  {c.e} {c.nombre}
                </button>
              ))}
            </div>
            {tipo === "ingreso" && categoria === "Bizum" && (
              <div className="field" style={{ marginTop: 10 }}>
                <span>¿Qué gasto compensa?</span>
                <div className="chips" style={{ marginBottom: 0 }}>
                  {CATS.map((c) => (
                    <button type="button" key={c.n} className={"chip " + (compensa === c.n ? "on" : "")} onClick={() => setCompensa(c.n)}>
                      {c.e} {c.nombre}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="card">
            <label className="field">
              <span>Fecha</span>
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </label>
            <label className="field" style={{ marginBottom: 0 }}>
              <span>Nota (opcional)</span>
              <input placeholder="Ej. Cena con amigos" value={nota} onChange={(e) => setNota(e.target.value)} />
            </label>
          </div>
          <button className="btn" style={{ marginTop: 16 }} disabled={!importe}>
            {ok ? "✓ Guardado" : tipo === "ingreso" ? "Guardar ingreso" : "Guardar gasto"}
          </button>
        </form>
      )}

      {modo === "extracto" && (
        <ImportarExtracto
          reglas={reglas} vistos={vistos} movs={movs} borrador={borrador} setBorrador={setBorrador}
          onConfirmar={onConfirmar} abrirItem={abrirItem} irA={irA} perfiles={perfiles} guardarPerfil={guardarPerfil}
        />
      )}
    </div>
  );
}

/* ---------- pestaña INVERSIONES ---------- */

function Inversiones({ inversiones, setInversiones, onAnadir, onBorrar }) {
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState(TIPOS_INV[0]);
  const [invertido, setInvertido] = useState("");
  const [fecha, setFecha] = useState(hoy());

  const totInv = inversiones.reduce((s, i) => s + i.invertido, 0);
  const totVal = inversiones.reduce((s, i) => s + i.valor, 0);
  const gan = totVal - totInv;
  const rent = totInv ? (gan / totInv) * 100 : 0;

  function guardar(e) {
    e.preventDefault();
    const n = parseFloat(String(invertido).replace(",", "."));
    if (!nombre.trim() || !n) return;
    onAnadir({ id: Date.now(), nombre: nombre.trim(), tipo, invertido: n, valor: n, fecha });
    setNombre(""); setInvertido(""); setAbierto(false);
  }

  const setValor = (id, v) =>
    setInversiones(inversiones.map((i) => (i.id === id ? { ...i, valor: parseFloat(String(v).replace(",", ".")) || 0 } : i)));

  return (
    <div className="screen">
      <h1>Inversiones</h1>
      <p className="sub">Tu cartera y su evolución</p>

      <div className="hero">
        <div className="label">Valor actual de la cartera</div>
        <div className="big">{eur(totVal)}</div>
        <span className="pill">
          {gan >= 0 ? "▲ +" : "▼ "}{eur(gan)} ({rent.toFixed(1)}%)
        </span>
      </div>
      <div className="grid2">
        <div className="card stat"><div className="k">Total invertido</div><div className="v">{eur0(totInv)}</div></div>
        <div className="card stat"><div className="k">Posiciones</div><div className="v">{inversiones.length}</div></div>
      </div>

      <h2>Mis posiciones</h2>
      {inversiones.length === 0 && <div className="card empty">Añade tu primera inversión con el botón +</div>}
      {inversiones.map((i) => {
        const g = i.valor - i.invertido;
        const r = i.invertido ? (g / i.invertido) * 100 : 0;
        return (
          <div className="card" key={i.id}>
            <div className="row" style={{ padding: 0 }}>
              <div className="ico" style={{ background: "#7c5cff26" }}>📈</div>
              <div className="mid">
                <div className="t">{i.nombre}</div>
                <div className="s">{i.tipo} · {i.fecha}</div>
              </div>
              <button className="del" onClick={() => onBorrar(i.id)}>✕</button>
            </div>
            <div className="grid2" style={{ alignItems: "end" }}>
              <div className="stat"><div className="k">Invertido</div><div className="v" style={{ fontSize: 17 }}>{eur(i.invertido)}</div></div>
              <label className="stat">
                <div className="k">Valor actual (€)</div>
                <input inputMode="decimal" defaultValue={i.valor} onBlur={(e) => setValor(i.id, e.target.value)} style={{ padding: 8, marginTop: 4 }} />
              </label>
            </div>
            <div className={"s " + (g >= 0 ? "pos" : "neg")} style={{ marginTop: 10, fontWeight: 600 }}>
              {g >= 0 ? "+" : ""}{eur(g)} ({r.toFixed(1)}%)
            </div>
          </div>
        );
      })}

      <button className="fab" onClick={() => setAbierto(true)} aria-label="Añadir inversión">+</button>

      {abierto && (
        <div className="sheet-bg" onClick={() => setAbierto(false)}>
          <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={guardar}>
            <h3>Nueva inversión</h3>
            <label className="field"><span>Nombre</span>
              <input placeholder="Ej. Fondo MSCI World" value={nombre} onChange={(e) => setNombre(e.target.value)} />
            </label>
            <label className="field"><span>Tipo</span>
              <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
                {TIPOS_INV.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label className="field"><span>Importe invertido (€)</span>
              <input inputMode="decimal" placeholder="0,00" value={invertido} onChange={(e) => setInvertido(e.target.value)} />
            </label>
            <label className="field"><span>Fecha</span>
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </label>
            <button className="btn">Guardar</button>
          </form>
        </div>
      )}
    </div>
  );
}

/* ---------- pestaña GASTOS ---------- */

function Gastos({ movs, abrir, onReset, onBorrar }) {
  const gastos = paraAnalitica(movs);
  const now = new Date();
  const [modo, setModo] = useState("mes");
  const [y, setY] = useState(now.getFullYear());
  const [m, setM] = useState(now.getMonth());
  const [filtro, setFiltro] = useState("Todas");
  const [seleccion, setSeleccion] = useState(null); // null = modo normal; Set de ids = modo selección

  const prefijo = modo === "mes" ? `${y}-${String(m + 1).padStart(2, "0")}` : `${y}`;
  const periodo = useMemo(() => gastos.filter((g) => g.fecha.startsWith(prefijo)), [gastos, prefijo]);
  const total = periodo.reduce((s, g) => s + g.importe, 0);
  const porCat = sumPorCategoria(periodo);
  const totalCat = porCat.reduce((s, d) => s + d.total, 0);

  const periodoMovs = movs.filter((g) => g.fecha.startsWith(prefijo));
  const ingresosPeriodo = periodoMovs.filter((g) => esIngreso(g) && g.categoria !== "Bizum").reduce((s, g) => s + g.importe, 0);
  const invertidoPeriodo = periodoMovs.filter((g) => g.categoria === CAT_INVERSION.n).reduce((s, g) => s + g.importe, 0);
  const nGastos = periodoMovs.filter((g) => !esIngreso(g) && g.categoria !== CAT_INVERSION.n).length;
  const lista =
    filtro === "Todas" ? periodoMovs
    : filtro === "Ingresos" ? periodoMovs.filter(esIngreso)
    : periodoMovs.filter((g) => !esIngreso(g) && g.categoria === filtro);

  const mensual = MESES.map((_, i) => {
    const k = `${y}-${String(i + 1).padStart(2, "0")}`;
    return Math.max(0, gastos.filter((g) => g.fecha.startsWith(k)).reduce((s, g) => s + g.importe, 0));
  });
  const max = Math.max(...mensual, 1);
  const mesesConGasto = mensual.filter((v) => v > 0.005);
  const mesCaro = mesesConGasto.length ? mensual.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v)[0] : null;
  const st = statsMes(gastos, y, m);

  const diasMes = new Date(y, m + 1, 0).getDate();
  const diario = Array.from({ length: diasMes }, (_, i) => {
    const k = `${prefijo}-${String(i + 1).padStart(2, "0")}`;
    return Math.max(0, gastos.filter((g) => g.fecha === k).reduce((s, g) => s + g.importe, 0));
  });
  const maxDia = Math.max(...diario, 1);
  const hoyKey = hoy();

  const mover = (d) => {
    if (modo === "año") return setY(y + d);
    const f = new Date(y, m + d, 1);
    setY(f.getFullYear()); setM(f.getMonth());
  };

  const grupos = {};
  lista.forEach((g) => (grupos[g.fecha] = grupos[g.fecha] || []).push(g));
  const fechas = Object.keys(grupos).sort((a, b) => b.localeCompare(a));

  return (
    <div className="screen">
      <h1>Gastos</h1>
      <p className="sub">Cuánto gastas y en qué</p>

      <div className="seg">
        <button className={modo === "mes" ? "on" : ""} onClick={() => setModo("mes")}>Mes</button>
        <button className={modo === "año" ? "on" : ""} onClick={() => setModo("año")}>Año</button>
      </div>

      <div className="nav-m">
        <button onClick={() => mover(-1)}>‹</button>
        <b>{modo === "mes" ? nombreMes(y, m) : y}</b>
        <button onClick={() => mover(1)}>›</button>
      </div>

      <div className="hero split">
        <div>
        <div className="label">Total {modo === "mes" ? "del mes" : "del año"}</div>
        <div className="big">{eur(total)}</div>
        <span className="pill">{nGastos} gastos{ingresosPeriodo > 0 && ` · +${eur0(ingresosPeriodo)} ingresos`}{invertidoPeriodo > 0 && ` · ${eur0(invertidoPeriodo)} invertidos`}</span>
        </div>
        {modo === "mes" ? (
          <HeroSide a={["Mes anterior", eur0(st.prev)]} b={[`Media ${y}`, st.media === null ? "—" : eur0(st.media)]} />
        ) : (
          <HeroSide
            a={["Media al mes", mesesConGasto.length ? eur0(total / mesesConGasto.length) : "—"]}
            b={["Mes más caro", mesCaro ? `${MESES[mesCaro.i]} · ${eur0(mesCaro.v)}` : "—"]}
          />
        )}
      </div>

      {modo === "mes" ? (
        <>
          <h2>Evolución diaria</h2>
          <div className="card graf">
            <BarrasEje
              dias valores={diario}
              etiquetas={diario.map((_, i) => (i === 0 || (i + 1) % 5 === 0 ? String(i + 1) : ""))}
              actual={diario.findIndex((_, i) => `${prefijo}-${String(i + 1).padStart(2, "0")}` === hoyKey)}
            />
          </div>
        </>
      ) : (
        <>
          <h2>Evolución {y}</h2>
          <div className="card graf">
            <BarrasEje valores={mensual} etiquetas={MESES.map((m) => m[0].toUpperCase())} actual={y === now.getFullYear() ? now.getMonth() : -1} />
          </div>
        </>
      )}

      {porCat.length > 0 && (
        <>
          <h2>Por categoría</h2>
          <div className="card">
            {porCat.map((d) => (
              <div className="cat-bar" key={d.n}>
                <div className="h"><span>{catOf(d.n).e} {nCat(d.n)}</span><b>{eur(d.total)}</b></div>
                <div className="track"><i style={{ width: `${(d.total / totalCat) * 100}%`, background: catOf(d.n).c }} /></div>
              </div>
            ))}
          </div>
        </>
      )}

      <h2>Movimientos</h2>
      <div className="scroll-x">
        {["Todas", ...CATS.map((c) => c.n), CAT_INVERSION.n, "Ingresos"].map((c) => (
          <button key={c} className={"chip " + (filtro === c ? "on" : "")} onClick={() => setFiltro(c)}>{c === "Todas" || c === "Ingresos" ? c : nCat(c)}</button>
        ))}
      </div>

      {fechas.length === 0 && <div className="empty">No hay movimientos en este periodo</div>}
      {fechas.map((f) => (
        <div key={f}>
          <div className="dia">{fechaLarga(f)}</div>
          <div className="card" style={{ padding: "4px 16px" }}>
            {grupos[f].map((g) =>
              seleccion && !g.inversionId ? (
                <FilaGasto key={g.id} g={g} sel={seleccion.has(g.id)} onOpen={() => {
                  const n = new Set(seleccion); n.has(g.id) ? n.delete(g.id) : n.add(g.id); setSeleccion(n);
                }} />
              ) : (
                <FilaGasto key={g.id} g={g} onOpen={seleccion ? undefined : abrir} />
              )
            )}
          </div>
        </div>
      ))}

      {!seleccion && (
        <ZonaDatos
          etiquetaPeriodo={modo === "mes" ? nombreMes(y, m) : String(y)} modo={modo}
          nPeriodo={periodoMovs.filter((g) => !g.inversionId).length}
          nTotal={movs.filter((g) => !g.inversionId).length}
          onSeleccionar={() => setSeleccion(new Set())}
          onBorrarPeriodo={() => onBorrar(periodoMovs.filter((g) => !g.inversionId).map((g) => g.id))}
          onReset={onReset}
        />
      )}

      {seleccion && (
        <div className="selbar">
          <span>{seleccion.size} seleccionados</span>
          <button className="btn ghost" onClick={() => setSeleccion(null)}>Cancelar</button>
          <BorrarSel n={seleccion.size} onBorrar={() => { onBorrar([...seleccion]); setSeleccion(null); }} />
        </div>
      )}
    </div>
  );
}

function BorrarSel({ n, onBorrar }) {
  const [seguro, setSeguro] = useState(false);
  useEffect(() => setSeguro(false), [n]);
  return (
    <button className="btn danger" disabled={n === 0} onClick={() => (seguro ? onBorrar() : setSeguro(true))}>
      {seguro ? "¿Seguro? Borrar" : "Borrar"}
    </button>
  );
}

function ZonaDatos({ etiquetaPeriodo, modo, nPeriodo, nTotal, onSeleccionar, onBorrarPeriodo, onReset }) {
  const [abierta, setAbierta] = useState(false);
  const [paso, setPaso] = useState(null); // "periodo" | "todo": pide confirmación
  const cerrar = () => { setAbierta(false); setPaso(null); };
  const aviso = "Las aportaciones a inversiones no se borran aquí: se quitan al borrar la inversión.";
  return (
    <div style={{ marginTop: 32 }}>
      <div className="dia">Datos</div>
      <button className="btn danger" style={{ marginTop: 8 }} onClick={() => setAbierta(true)}>🗑 Borrar movimientos</button>

      {abierta && (
        <div className="sheet-bg" onClick={cerrar}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            {!paso ? (
              <>
                <h3 style={{ margin: "0 0 12px" }}>Borrar movimientos</h3>
                <button className="btn ghost" onClick={() => { cerrar(); onSeleccionar(); }}>☑️ Elegir cuáles borrar</button>
                <button className="btn danger" style={{ marginTop: 10 }} disabled={nPeriodo === 0} onClick={() => setPaso("periodo")}>
                  Borrar {modo === "mes" ? "el mes" : "el año"}: {etiquetaPeriodo} ({nPeriodo})
                </button>
                <button className="btn danger" style={{ marginTop: 10 }} disabled={nTotal === 0} onClick={() => setPaso("todo")}>
                  Borrar todos los movimientos ({nTotal})
                </button>
                <p className="sub" style={{ fontSize: 12.5, margin: "12px 0 0" }}>{aviso}</p>
                <button className="btn ghost" style={{ marginTop: 10 }} onClick={cerrar}>Cancelar</button>
              </>
            ) : (
              <>
                <h3 style={{ margin: "0 0 6px" }}>
                  {paso === "periodo" ? `¿Borrar ${nPeriodo} movimientos de ${etiquetaPeriodo}?` : `¿Borrar los ${nTotal} movimientos?`}
                </h3>
                <p className="sub" style={{ fontSize: 13, margin: "0 0 14px" }}>
                  {paso === "todo" ? "Se borra también el borrador de extracto en curso. " : ""}
                  Podrás volver a importar esos movimientos desde el extracto. Se mantienen tus inversiones, el saldo inicial y lo aprendido de tus comercios.
                </p>
                <button className="btn danger" onClick={() => { paso === "todo" ? onReset() : onBorrarPeriodo(); cerrar(); }}>Sí, borrar</button>
                <button className="btn ghost" style={{ marginTop: 10 }} onClick={cerrar}>Cancelar</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- importar extracto ---------- */

const ICONO_ESTADO = { inversion: "📈", duplicado: "🔁", ignorar: "🚫", duda: "❓" };

function FilaExtracto({ it, onOpen }) {
  const importar = it.estado === "importar";
  const c = importar ? catOf(it.categoria) : null;
  const gasto = it.importe < 0;
  const texto = importar ? `Se importa · ${nCat(it.categoria)}` : it.etiqueta || it.estado;
  return (
    <div className={"row click " + (importar || it.estado === "duda" ? "" : "off")} role="button" onClick={() => onOpen(it)}>
      <div className="ico" style={{ background: importar ? c.c + "26" : it.estado === "duda" ? "#ffb34733" : "#8d93b826" }}>
        {importar ? c.e : ICONO_ESTADO[it.estado]}
      </div>
      <div className="mid">
        <div className="t">{it.titulo || it.nombre}</div>
        <div className="s">{fechaCorta(it.fecha)} · <span className={"est est-" + it.estado}>{texto}</span></div>
      </div>
      <div className={"amt " + (gasto ? "" : "pos")}>{gasto ? "−" : "+"}{eur(Math.abs(it.importe))}</div>
    </div>
  );
}

function MapeoColumnas({ cabecera, muestra, mapeo, onOk, onClose }) {
  const col = (v) => (v === null || v === undefined || v === "" ? "" : String(v));
  const [fecha, setFecha] = useState(col(mapeo.fecha));
  const [desc, setDesc] = useState(col(mapeo.desc?.[0]));
  const [desc2, setDesc2] = useState(col(mapeo.desc?.[1]));
  const [dos, setDos] = useState(mapeo.importe == null && (mapeo.cargo != null || mapeo.abono != null));
  const [importe, setImporte] = useState(col(mapeo.importe));
  const [cargo, setCargo] = useState(col(mapeo.cargo));
  const [abono, setAbono] = useState(col(mapeo.abono));
  const n = (v) => (v === "" ? null : Number(v));
  const nuevo = {
    fecha: n(fecha), desc: [n(desc), n(desc2)].filter((x) => x !== null),
    importe: dos ? null : n(importe), cargo: dos ? n(cargo) : null, abono: dos ? n(abono) : null, id: mapeo.id ?? null,
  };
  const valido = mapeoEsValido(nuevo);
  const f0 = muestra[0] || [];
  const ejemplo = valido ? `${parseFecha(f0[nuevo.fecha]) || "¿fecha?"} · ${nuevo.desc.map((i) => f0[i]).filter(Boolean).join(" ") || "—"} · ${
    nuevo.importe != null ? (parseImporte(f0[nuevo.importe]) ?? "¿importe?")
    : `${parseImporte(f0[nuevo.abono]) ?? 0} / −${parseImporte(f0[nuevo.cargo]) ?? 0}`}` : "";
  const opciones = (
    <>
      <option value="">— elige —</option>
      {cabecera.map((h, i) => <option key={i} value={i}>{`${i + 1}. ${h || "(sin título)"}${f0[i] ? ` — ej: ${String(f0[i]).slice(0, 18)}` : ""}`}</option>)}
    </>
  );
  const sel = (t, v, set, extra) => (
    <label className="field"><span>{t}</span><select value={v} onChange={(e) => set(e.target.value)}>{extra || opciones}</select></label>
  );
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (valido) onOk(nuevo); }}>
        <h3 style={{ margin: "0 0 4px" }}>Columnas del extracto</h3>
        <p className="sub" style={{ fontSize: 13, margin: "0 0 14px" }}>Dime qué columna es cada cosa. Lo recordaré para los extractos de este mismo banco.</p>
        {sel("Fecha", fecha, setFecha)}
        {sel("Descripción o concepto", desc, setDesc)}
        {sel("Descripción 2 (opcional)", desc2, setDesc2)}
        <div className="seg" style={{ marginBottom: 14 }}>
          <button type="button" className={!dos ? "on" : ""} onClick={() => setDos(false)}>Una columna de importe</button>
          <button type="button" className={dos ? "on" : ""} onClick={() => setDos(true)}>Cargo y abono</button>
        </div>
        {!dos ? sel("Importe (negativo = gasto)", importe, setImporte) : (<>{sel("Cargo / debe (gastos)", cargo, setCargo)}{sel("Abono / haber (ingresos)", abono, setAbono)}</>)}
        {valido && <p className="sub" style={{ fontSize: 12.5, margin: "0 0 4px" }}>Primera fila: {ejemplo}</p>}
        <button className="btn" style={{ marginTop: 12 }} disabled={!valido}>Usar estas columnas</button>
        <button type="button" className="btn ghost" style={{ marginTop: 10 }} onClick={onClose}>Cancelar</button>
      </form>
    </div>
  );
}

function ImportarExtracto({ reglas, vistos, movs, borrador, setBorrador, onConfirmar, abrirItem, irA, perfiles, guardarPerfil }) {
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState(null);
  const [filtro, setFiltro] = useState("todos");
  const [mapeando, setMapeando] = useState(null); // { texto, an } cuando hay que elegir columnas
  const res = borrador && borrador.items ? borrador : null; // el borrador se guarda: no pierdes el progreso al cambiar de pestaña

  // convierte el archivo en la lista de movimientos (mismo flujo para cualquier banco)
  function procesar(texto, an, opciones = {}) {
    const r = procesarExtracto(texto, an, reglas, new Set(vistos), movs, opciones);
    if (r.filas === 0) throw new Error("No he encontrado movimientos en el archivo. Si es de un banco nuevo, prueba a ajustar las columnas.");
    // si alguna categoría automática ya no existe (la borraste), va a la categoría general
    r.items = r.items.map((i) => (i.estado === "importar" ? { ...i, categoria: catValida(i.categoria, i.importe < 0 ? "gasto" : "ingreso") } : i));
    setBorrador({
      ...r, texto: texto.length < 1.5e6 ? texto : null, formato: an.formato,
      mapeo: an.mapeo, firma: an.firma, cabecera: an.cabecera, muestra: (an.filas || []).slice(an.headerIdx + 1, an.headerIdx + 4),
    });
  }

  async function elegir(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setError(""); setHecho(null); setFiltro("todos");
    try {
      const texto = await leerArchivo(f);
      const an = analizar(texto, perfiles);
      if (an.error) throw new Error(an.error);
      if (!an.ok) { setMapeando({ texto, an }); return; } // formato desconocido: pregunta las columnas
      procesar(texto, an);
    } catch (err) {
      setError(err.message || "No he podido leer el archivo.");
    }
  }

  // columnas elegidas a mano (o corregidas): se recuerdan para ese banco
  function aplicarMapeo(mapeo) {
    const base = mapeando ? { texto: mapeando.texto, an: mapeando.an } : { texto: res.texto, an: analizar(res.texto, { [res.firma]: res.mapeo }) };
    guardarPerfil(base.an.firma, mapeo);
    try { procesar(base.texto, { ...base.an, mapeo, ok: true }); setError(""); }
    catch (err) { setError(err.message); setBorrador(null); }
    setMapeando(null);
  }
  function invertirSignos() {
    const an = analizar(res.texto, { [res.firma]: res.mapeo });
    try { procesar(res.texto, an, { invertir: !res.invertir }); } catch (err) { setError(err.message); }
  }

  const c = res ? contar(res.items) : null;
  const descartados = res ? c.inversion + c.duplicado + c.ignorar : 0;
  const lista = !res ? [] : res.items.filter((i) =>
    filtro === "todos" ? true
    : filtro === "decidir" ? i.estado === "duda"
    : filtro === "importar" ? i.estado === "importar"
    : i.estado !== "importar" && i.estado !== "duda"
  );

  function confirmar() {
    setHecho({ n: c.importar, descartados });
    onConfirmar(res);
  }

  return (
    <>
      {!res && (
        <label className="drop">
          <b>Sube el extracto de tu banco</b>
          Archivo CSV de Trade Republic o de cualquier otro banco
          <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" onChange={elegir} />
        </label>
      )}

      {error && <div className="note" style={{ color: "var(--bad)" }}>{error}</div>}

      {hecho && !res && (
        <div className="card" style={{ marginTop: 12 }}>
          <b>✓ Extracto confirmado</b>
          <p className="sub" style={{ margin: "6px 0 12px" }}>
            Se han añadido {hecho.n} movimientos y se han descartado {hecho.descartados}.
          </p>
          <button className="btn" onClick={() => irA("gastos")}>Ver en Gastos</button>
        </div>
      )}

      {res && (
        <>
          <div className="card">
            <b>{res.items.length} movimientos en el archivo</b>
            <p className="sub" style={{ margin: "4px 0 0", fontSize: 12.5 }}>
              Formato detectado: {res.banco || "Trade Republic"}
              {res.omitidas > 0 ? ` · ${res.omitidas} filas sin fecha o importe omitidas` : ""}
            </p>
            {res.formato === "generico" && res.texto && (
              <div className="chips" style={{ margin: "10px 0 0" }}>
                <button className="chip" onClick={() => setMapeando({ editar: true })}>⚙️ Ajustar columnas</button>
                <button className={"chip " + (res.invertir ? "on" : "")} onClick={invertirSignos}>↔️ Gastos en positivo</button>
              </div>
            )}
            <p className="sub" style={{ margin: "6px 0 0", fontSize: 13 }}>
              Toca cualquiera para cambiar su estado o categoría. Al final, confirma y se aplica todo lo de la lista.
            </p>
          </div>

          <div className="scroll-x" style={{ marginTop: 14 }}>
            {[
              ["todos", `Todos · ${res.items.length}`],
              ["decidir", `❓ Por decidir · ${c.duda}`],
              ["importar", `✅ Se importan · ${c.importar}`],
              ["descartar", `🗑 Descartados · ${descartados}`],
            ].map(([k, t]) => (
              <button key={k} className={"chip " + (filtro === k ? "on" : "")} onClick={() => setFiltro(k)}>{t}</button>
            ))}
          </div>
          {descartados > 0 && (
            <p className="sub" style={{ fontSize: 12.5, margin: "4px 0 0" }}>
              Descartados: {[
                c.inversion && `${c.inversion} de inversión`,
                c.duplicado && `${c.duplicado} duplicados`,
                c.ignorar && `${c.ignorar} ignorados`,
              ].filter(Boolean).join(", ")}
            </p>
          )}

          <div className="card" style={{ padding: "4px 16px", marginTop: 12 }}>
            {lista.length === 0 ? <div className="empty">No hay movimientos en este filtro</div> : lista.map((it) => <FilaExtracto key={it.id} it={it} onOpen={abrirItem} />)}
          </div>

          <div className="card" style={{ marginTop: 16 }}>
            <b>Se añadirán {c.importar} movimientos</b>
            <p className="sub" style={{ margin: "4px 0 0", fontSize: 13 }}>
              {descartados} se descartan{c.duda > 0 ? ` · faltan ${c.duda} por decidir` : ""}
            </p>
          </div>
          <button className="btn" style={{ marginTop: 12 }} onClick={confirmar} disabled={c.duda > 0}>Confirmar movimientos</button>
          {c.duda > 0 && <p className="sub" style={{ textAlign: "center", fontSize: 12.5, margin: "8px 0 0" }}>Decide los {c.duda} marcados con ❓ para poder confirmar.</p>}
          <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => setBorrador(null)}>Cancelar importación</button>
        </>
      )}

      {mapeando && (
        <MapeoColumnas
          cabecera={mapeando.editar ? res.cabecera : mapeando.an.cabecera}
          muestra={mapeando.editar ? res.muestra : mapeando.an.filas.slice(mapeando.an.headerIdx + 1, mapeando.an.headerIdx + 4)}
          mapeo={mapeando.editar ? res.mapeo : mapeando.an.mapeo}
          onOk={aplicarMapeo}
          onClose={() => setMapeando(null)}
        />
      )}
      {res && res.formato === "generico" && res.invertir && <p className="sub" style={{ fontSize: 12.5, textAlign: "center", marginTop: 10 }}>Todos los importes venían en positivo: los he tratado como gastos. Si no es así, desactiva “Gastos en positivo”.</p>}
    </>
  );
}

function DetalleExtracto({ it, onSave, onQuitar, onClose }) {
  const gasto = it.importe < 0;
  const lista = gasto ? CATS : INGRESO_CATS;
  const [sel, setSel] = useState(it.estado === "importar" ? it.categoria : it.estado === "duda" ? null : "__" + it.estado);
  const [importe, setImporte] = useState(String(Math.abs(it.importe)).replace(".", ","));
  const [fecha, setFecha] = useState(it.fecha);
  const [titulo, setTitulo] = useState(it.titulo || it.nombre);
  const [nota, setNota] = useState(it.nota && it.nota !== it.nombre ? it.nota : "");
  const [compensa, setCompensa] = useState(catValida(it.compensa || "Ocio", "gasto"));
  const [recordar, setRecordar] = useState(true);

  const esCat = !!sel && !sel.startsWith("__");
  const n = parseFloat(String(importe).replace(",", "."));
  const valido = !!sel && (!esCat || (n > 0 && !!fecha));
  const AYUDA = {
    __ignorar: "No cuenta ni como gasto ni como ingreso (por ejemplo, un traspaso entre tus propias cuentas).",
    __inversion: "Se descarta: las aportaciones a inversión las apuntas tú en la pestaña Inversiones.",
    __duplicado: "Se descarta: ya lo tienes apuntado.",
  };

  function guardar(e, pasar) {
    e.preventDefault();
    if (!valido) return;
    let patch;
    if (esCat) {
      patch = {
        estado: "importar", categoria: sel, etiqueta: undefined, importe: gasto ? -n : n, fecha,
        titulo: titulo.trim() || it.nombre, nota: nota.trim(), compensa: !gasto && sel === "Bizum" ? compensa : undefined,
      };
    } else if (sel === "__ignorar") patch = { estado: "ignorar", etiqueta: "Ignorado" };
    else if (sel === "__inversion") patch = { estado: "inversion", etiqueta: "Inversión" };
    else patch = { estado: "duplicado", etiqueta: "Duplicado" };
    onSave(it, patch, recordar && (esCat || sel === "__ignorar"), !!pasar && esCat);
  }

  const opcion = (k, texto) => (
    <button type="button" key={k} className={"chip " + (sel === k ? "on" : "")} onClick={() => setSel(k)}>{texto}</button>
  );

  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={guardar}>
        <input className="titulo-edit" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={it.nombre} aria-label="Título" />
        <div className="s" style={{ color: "var(--muted)", fontSize: 13 }}>{tipoLegible(it.tipoCsv)} · {fechaLarga(it.fecha)}</div>
        <div className={"big-num " + (gasto ? "" : "pos")}>{gasto ? "−" : "+"}{eur(Math.abs(it.importe))}</div>

        <div className="field"><span>¿Qué hacemos con este movimiento?</span>
          <div className="chips" style={{ marginBottom: 0 }}>
            {lista.map((c) => opcion(c.n, `${c.e} ${c.nombre}`))}
            {opcion("__ignorar", "🚫 Ignorar")}
            {opcion("__inversion", "📈 Inversión")}
            {opcion("__duplicado", "🔁 Duplicado")}
          </div>
        </div>
        {sel && AYUDA[sel] && <p className="sub" style={{ fontSize: 12.5, margin: "0 0 12px" }}>{AYUDA[sel]}</p>}

        {esCat && (
          <>
            {!gasto && sel === "Bizum" && (
              <div className="field"><span>¿Qué gasto compensa?</span>
                <div className="chips" style={{ marginBottom: 0 }}>
                  {CATS.map((x) => (
                    <button type="button" key={x.n} className={"chip " + (compensa === x.n ? "on" : "")} onClick={() => setCompensa(x.n)}>{x.e} {x.nombre}</button>
                  ))}
                </div>
              </div>
            )}
            <label className="field"><span>Importe (€)</span>
              <input inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} />
            </label>
            <label className="field"><span>Fecha</span>
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </label>
            <label className="field"><span>Nota</span>
              <input placeholder="Ej. Cena con amigos" value={nota} onChange={(e) => setNota(e.target.value)} />
            </label>
          </>
        )}

        {(esCat || sel === "__ignorar") && (
          <label className="check" style={{ marginBottom: 4 }}>
            <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />
            <span>Recordar para “{it.nombre}”</span>
          </label>
        )}

        {esCat && (
          <button type="button" className="btn" style={{ marginTop: 14 }} disabled={!valido} onClick={(e) => guardar(e, true)}>Pasar a la app</button>
        )}
        {esCat && <p className="sub" style={{ fontSize: 12.5, margin: "6px 2px 0", textAlign: "center" }}>Se apunta ya en tus movimientos y desaparece de esta lista.</p>}
        <button className={"btn " + (esCat ? "ghost" : "")} style={{ marginTop: esCat ? 10 : 14 }} disabled={!valido}>Guardar en la lista</button>
        <button type="button" className="btn danger" style={{ marginTop: 10 }} onClick={() => onQuitar(it)}>Eliminar de la lista</button>
        <button type="button" className="btn ghost" style={{ marginTop: 10 }} onClick={onClose}>Cancelar</button>
      </form>
    </div>
  );
}

/* ---------- física de los gestos: resortes, velocidad y proyección ---------- */

const reducido = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// Resorte críticamente amortiguado (sin rebote) que arranca con la velocidad del dedo (px/s).
// "response" = lo rápido que llega al destino, en segundos. Devuelve una función para cancelarlo.
function resorte({ desde, hasta, vel = 0, response = 0.35, frame, fin, corta }) {
  if (reducido()) { frame(hasta); if (fin) fin(); return () => {}; }
  const w = (2 * Math.PI) / response;
  const x0 = desde - hasta;
  let raf, t0 = null;
  const paso = (ts) => {
    if (t0 === null) t0 = ts;
    const t = (ts - t0) / 1000;
    const x = (x0 + (vel + w * x0) * t) * Math.exp(-w * t);
    if ((t > 0.04 && Math.abs(x) < 0.4) || (corta && corta(hasta + x))) { frame(hasta); if (fin) fin(); return; }
    frame(hasta + x);
    raf = requestAnimationFrame(paso);
  };
  raf = requestAnimationFrame(paso);
  return () => cancelAnimationFrame(raf);
}

// velocidad (px/s) a partir de las últimas posiciones del dedo
function velocidad(hist) {
  if (hist.length < 2) return 0;
  const b = hist[hist.length - 1];
  let a = hist[0];
  for (const h of hist) if (b.t - h.t <= 100) { a = h; break; }
  return b.t === a.t ? 0 : ((b.v - a.v) / (b.t - a.t)) * 1000;
}

// hasta dónde llegaría el gesto si lo soltaras con esa velocidad (como la inercia del scroll)
const proyecta = (v, d = 0.99) => ((v / 1000) * d) / (1 - d);

// resistencia progresiva en los bordes: cuanto más tiras, menos sigue
const gomaElastica = (x, dim, c = 0.55) => (x * dim * c) / (dim + c * Math.abs(x));

/* ---------- ventanas emergentes: fondo bloqueado y cierre deslizando hacia abajo ---------- */

function useVentanas() {
  useEffect(() => {
    // mientras haya una ventana abierta, la pantalla de detrás no se mueve
    const mo = new MutationObserver(() => {
      document.body.classList.toggle("lock", !!document.querySelector(".sheet-bg, .reporte"));
    });
    mo.observe(document.body, { childList: true, subtree: true });

    let g = null;
    const poner = (sheet, y) => {
      sheet.__x = y;
      sheet.style.transform = `translateY(${y}px)`;
      const bg = sheet.closest(".sheet-bg");
      // al bajar la ventana, el fondo oscuro se aclara con ella
      if (bg) bg.style.setProperty("--scrim", String(0.6 * (1 - Math.min(Math.max(y, 0) / (sheet.offsetHeight || 400), 1))));
    };
    const limpiar = (sheet) => {
      sheet.__x = 0; sheet.__cancel = null; sheet.style.transform = ""; sheet.style.transition = "";
      const bg = sheet.closest(".sheet-bg"); if (bg) bg.style.removeProperty("--scrim");
    };

    const down = (e) => {
      const el = e.target.closest ? e.target : null;
      const sheet = el && el.closest(".sheet");
      const scroller = el && el.closest(".sheet, .reporte");
      const t0 = e.touches[0];
      g = {
        sheet, scroller, modal: !!document.querySelector(".sheet-bg, .reporte"),
        drag: !!sheet && e.touches.length === 1 && !el.closest("input, textarea, select"),
        x: t0.clientX, y: t0.clientY, ly: t0.clientY, base: 0, y_: 0, modo: null, hist: [{ t: Date.now(), v: t0.clientY }],
      };
      // si la ventana aún se estaba moviendo, se agarra desde donde está en pantalla
      if (sheet && sheet.__cancel) {
        sheet.__cancel(); sheet.__cancel = null;
        g.base = sheet.__x || 0;
        if (g.drag) g.modo = "arrastrar";
      }
    };
    const move = (e) => {
      if (!g || !g.modal) return;
      const tt = e.touches[0];
      const dx = tt.clientX - g.x, dy = tt.clientY - g.y, paso = tt.clientY - g.ly;
      g.ly = tt.clientY;
      g.hist.push({ t: Date.now(), v: tt.clientY });
      if (g.hist.length > 8) g.hist.shift();
      // un gesto que empieza fuera de la ventana (en el fondo) nunca debe mover lo que hay detrás
      if (!g.scroller) { e.preventDefault(); return; }
      if (g.modo === null) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        g.modo = g.drag && dy > 0 && g.sheet.scrollTop <= 0 && Math.abs(dy) > Math.abs(dx) ? "arrastrar" : "scroll";
      }
      if (g.modo === "arrastrar") {
        e.preventDefault();
        const y = g.base + dy;
        g.y_ = y < 0 ? -gomaElastica(-y, 320, 0.4) : y;
        g.sheet.style.transition = "none";
        poner(g.sheet, g.y_);
        return;
      }
      // scroll dentro de la ventana: si no hay más recorrido, el gesto no pasa a la pantalla de detrás
      if (Math.abs(dy) >= Math.abs(dx) && !(e.target.closest && e.target.closest(".scroll-x"))) {
        const sc = g.scroller;
        const puedeBajar = sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1;
        const puedeSubir = sc.scrollTop > 0;
        if ((paso < 0 && !puedeBajar) || (paso > 0 && !puedeSubir)) e.preventDefault();
      }
    };
    const fin = (cancelado) => {
      if (!g || g.modo !== "arrastrar") { g = null; return; }
      const { sheet, hist } = g;
      const y = g.y_;
      g = null;
      const v = velocidad(hist);
      // decide por dónde terminaría el gesto, no por dónde lo has soltado
      const cierra = !cancelado && y > 12 && y + proyecta(v) > 150;
      if (cierra) {
        sheet.__cancel = resorte({
          desde: y, hasta: sheet.offsetHeight + 30, vel: Math.max(v, 0), response: 0.26,
          corta: (p) => p >= sheet.offsetHeight,
          frame: (p) => poner(sheet, p),
          fin: () => { const bg = sheet.closest(".sheet-bg"); if (bg) bg.click(); sheet.__cancel = null; },
        });
      } else {
        sheet.__cancel = resorte({ desde: y, hasta: 0, vel: v, response: 0.38, frame: (p) => poner(sheet, p), fin: () => limpiar(sheet) });
      }
    };
    const end = () => fin(false), cancel = () => fin(true);
    document.addEventListener("touchstart", down, { passive: true });
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("touchend", end);
    document.addEventListener("touchcancel", cancel);
    return () => {
      mo.disconnect();
      document.removeEventListener("touchstart", down);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", cancel);
    };
  }, []);
}

/* ---------- páginas con deslizamiento entre pestañas ---------- */

// Aviso con "Deshacer": se puede quitar deslizándolo hacia abajo (o con un toque rápido y fuerte hacia abajo)
function Aviso({ toast, onDeshacer, onCerrar, onPausa, onReanudar }) {
  const ref = useRef(null);
  const g = useRef(null);
  const mover = (y, transicion) => {
    const el = ref.current; if (!el) return;
    el.style.transition = transicion || "none";
    el.style.transform = `translate(-50%, ${y}px)`;
  };
  const down = (e) => {
    if (e.target.closest("button")) return;
    g.current = { y0: e.clientY, t0: performance.now(), y: 0, v: 0, ult: [e.clientY, performance.now()] };
    ref.current.style.animation = "none";
    ref.current.setPointerCapture?.(e.pointerId);
    onPausa();
  };
  const move = (e) => {
    const d = g.current; if (!d) return;
    const dy = e.clientY - d.y0;
    const ahora = performance.now();
    d.v = (e.clientY - d.ult[0]) / Math.max(1, ahora - d.ult[1]); d.ult = [e.clientY, ahora];
    d.y = dy > 0 ? dy : -Math.sqrt(-dy) * 2.5; // hacia arriba, con goma elástica
    mover(d.y);
  };
  const up = () => {
    const d = g.current; if (!d) return;
    g.current = null;
    if (d.y > 36 || d.v > 0.6) {
      mover(160, "transform 0.22s cubic-bezier(0.32,0.72,0,1), opacity 0.22s ease");
      ref.current.style.opacity = "0";
      setTimeout(onCerrar, 200);
    } else {
      mover(0, "transform 0.35s cubic-bezier(0.32,0.72,0,1)");
      onReanudar();
    }
  };
  return (
    <div ref={ref} className="toast" role="status" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <span>{toast.texto}</span>
      <button onClick={onDeshacer}>Deshacer</button>
    </div>
  );
}

// sube al principio en ~0,25 s (el "smooth" nativo tarda más cuanto más abajo estés)
function subirArriba() {
  const y0 = window.scrollY;
  if (y0 <= 0) return;
  if (reducido()) { window.scrollTo(0, 0); return; }
  const dur = 260, t0 = performance.now();
  const paso = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    window.scrollTo(0, y0 * (1 - (1 - Math.pow(1 - k, 3))));
    if (k < 1) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
}

function Paginas({ tab, orden, dir, onCambiar, atras, children }) {
  const ref = useRef(null);
  const st = useRef(null);
  const anim = useRef({ cancel: null, x: 0 });
  const idx = orden.indexOf(tab);
  const pagina = () => ref.current && ref.current.firstElementChild;

  const poner = (el, x) => {
    anim.current.x = x;
    el.style.transform = `translateX(${x}px)`;
    el.style.opacity = String(1 - Math.min(Math.abs(x) / (window.innerWidth * 1.4), 0.4));
  };
  const limpiar = (el) => { anim.current.x = 0; anim.current.cancel = null; el.style.transform = ""; el.style.opacity = ""; };

  function down(e) {
    // no se desliza desde listas con scroll horizontal ni campos de texto
    if (e.touches.length !== 1 || e.target.closest(".scroll-x, input, textarea, select, .no-swipe")) { st.current = null; return; }
    const t = e.touches[0];
    st.current = { x: t.clientX, y: t.clientY, dx: 0, lock: null, base: 0, hist: [{ t: Date.now(), v: t.clientX }] };
    // si la página aún se estaba moviendo, se agarra desde donde está
    if (anim.current.cancel) {
      anim.current.cancel(); anim.current.cancel = null;
      st.current.base = anim.current.x; st.current.lock = "h";
    }
  }
  function move(e) {
    const s = st.current;
    if (!s) return;
    const t = e.touches[0];
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    s.hist.push({ t: Date.now(), v: t.clientX });
    if (s.hist.length > 8) s.hist.shift();
    if (s.lock === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      s.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? "h" : "v";
    }
    if (s.lock !== "h") return;
    const el = pagina();
    if (!el) return;
    const x = s.base + dx;
    s.dx = x;
    const hay = atras || (x < 0 ? idx < orden.length - 1 : idx > 0);
    el.style.transition = "none";
    poner(el, hay ? x : gomaElastica(x, window.innerWidth, 0.35)); // en los extremos "tira" con resistencia
  }
  function fin(cancelado) {
    const s = st.current;
    st.current = null;
    if (!s || s.lock !== "h") return;
    const el = pagina();
    if (!el) return;
    const w = window.innerWidth;
    const v = velocidad(s.hist);
    const x = anim.current.x;
    const destino = x + proyecta(v); // dónde acabaría con la inercia
    const next = destino < 0 ? idx + 1 : idx - 1;
    const ok = !cancelado && Math.abs(destino) > w * 0.3 && Math.abs(x) > 12 && (atras || (next >= 0 && next < orden.length));
    if (ok) {
      // la página sale con el impulso del dedo y la siguiente entra enseguida, sin pausa
      el.style.transition = "transform .14s ease-out, opacity .14s ease-out";
      el.style.transform = `translateX(${destino < 0 ? -w * 0.5 : w * 0.5}px)`;
      el.style.opacity = "0";
      setTimeout(() => {
        anim.current.cancel = null; anim.current.x = 0;
        if (atras) { atras(); limpiar(el); el.style.transition = ""; } else onCambiar(orden[next]);
      }, 110);
    } else {
      anim.current.cancel = resorte({ desde: x, hasta: 0, vel: v, response: 0.35, frame: (p) => poner(el, p), fin: () => limpiar(el) });
    }
  }

  return (
    <div ref={ref} className="pages" onTouchStart={down} onTouchMove={move} onTouchEnd={() => fin(false)} onTouchCancel={() => fin(true)}>
      <div key={tab} className={"page " + (dir > 0 ? "from-r" : dir < 0 ? "from-l" : "")}>{children}</div>
    </div>
  );
}

/* ---------- REPORTE ---------- */

const pad2 = (n) => String(n).padStart(2, "0");

function Reporte({ movs, onClose }) {
  const [per, setPer] = useState("anio"); // "anio" = este año · "ultimo" = últimos 12 meses
  const refR = useRef(null);
  const gR = useRef(null);
  // deslizar hacia un lado (izquierda o derecha) cierra el reporte, como el botón "Cerrar"
  const aR = useRef({ cancel: null, x: 0 });
  const ponerR = (x) => { aR.current.x = x; refR.current.style.transform = `translateX(${x}px)`; };
  const tDown = (e) => {
    const t = e.touches[0];
    gR.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, dx: 0, lock: null, base: 0, hist: [{ t: Date.now(), v: t.clientX }] } : null;
    if (gR.current && aR.current.cancel) { aR.current.cancel(); aR.current.cancel = null; gR.current.base = aR.current.x; gR.current.lock = "h"; }
  };
  const tMove = (e) => {
    const g = gR.current; if (!g) return;
    const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    g.hist.push({ t: Date.now(), v: t.clientX }); if (g.hist.length > 8) g.hist.shift();
    if (g.lock === null) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; g.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? "h" : "v"; }
    if (g.lock !== "h") return;
    ponerR(g.base + dx);
  };
  const tFin = (cancel) => {
    const g = gR.current; gR.current = null;
    if (!g || g.lock !== "h") return;
    const w = window.innerWidth, v = velocidad(g.hist), x = aR.current.x;
    const destino = x + proyecta(v);
    if (!cancel && Math.abs(destino) > w * 0.3 && Math.abs(x) > 12) {
      aR.current.cancel = resorte({ desde: x, hasta: (destino < 0 ? -1 : 1) * w, vel: v, response: 0.24, corta: (p) => Math.abs(p) >= w, frame: ponerR, fin: onClose });
    } else {
      aR.current.cancel = resorte({ desde: x, hasta: 0, vel: v, response: 0.35, frame: ponerR, fin: () => { refR.current.style.transform = ""; } });
    }
  };
  const now = new Date();
  const y = now.getFullYear(), mNow = now.getMonth();
  const meses = per === "anio"
    ? Array.from({ length: mNow + 1 }, (_, i) => ({ y, m: i }))
    : Array.from({ length: 12 }, (_, i) => { const d = new Date(y, mNow - 11 + i, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const keys = meses.map((k) => `${k.y}-${pad2(k.m + 1)}`);
  const enPer = movs.filter((g) => keys.includes(g.fecha.slice(0, 7)));
  const analitica = paraAnalitica(enPer);
  const suma = (l) => l.reduce((a, g) => a + g.importe, 0);

  const porMes = keys.map((k, i) => ({
    etq: MESES[meses[i].m] + (per === "ultimo" ? " " + String(meses[i].y).slice(2) : ""),
    gasto: suma(analitica.filter((g) => g.fecha.startsWith(k))),
    ingreso: suma(enPer.filter((g) => esIngreso(g) && g.categoria !== "Bizum" && g.fecha.startsWith(k))),
  }));
  const totalGasto = suma(analitica);
  const ingresosPer = enPer.filter((g) => esIngreso(g) && g.categoria !== "Bizum");
  const totalIngresos = suma(ingresosPer);
  const bizum = suma(enPer.filter((g) => esIngreso(g) && g.categoria === "Bizum"));
  const invertido = suma(enPer.filter((g) => g.categoria === CAT_INVERSION.n));
  const ahorrado = totalIngresos - totalGasto;
  const tasa = totalIngresos > 0 ? (ahorrado / totalIngresos) * 100 : null;

  const conGasto = porMes.filter((x) => x.gasto > 0.005);
  const conIngreso = porMes.filter((x) => x.ingreso > 0.005);
  const mediaGasto = conGasto.length ? totalGasto / conGasto.length : null;
  const mediaIngreso = conIngreso.length ? totalIngresos / conIngreso.length : null;
  const inicio = new Date(keys[0] + "-01T00:00:00");
  const dias = Math.max(1, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - inicio) / 864e5) + 1);
  const caro = conGasto.length ? [...conGasto].sort((a, b) => b.gasto - a.gasto)[0] : null;
  const sinActual = conGasto.length > 1 ? conGasto.slice(0, -1) : conGasto; // el mes en curso está a medias
  const barato = sinActual.length ? [...sinActual].sort((a, b) => a.gasto - b.gasto)[0] : null;
  const maxMes = Math.max(...porMes.map((x) => x.gasto), 1);

  const porCat = sumPorCategoria(analitica);
  const totalCat = porCat.reduce((a, d) => a + d.total, 0);
  const ingCat = {};
  ingresosPer.forEach((g) => (ingCat[g.categoria] = (ingCat[g.categoria] || 0) + g.importe));
  const ingLista = Object.entries(ingCat).sort((a, b) => b[1] - a[1]);
  const top = enPer.filter((g) => !esIngreso(g) && g.categoria !== CAT_INVERSION.n).sort((a, b) => b.importe - a.importe).slice(0, 5);
  const etiquetaPer = per === "anio" ? `Enero – ${nombreMes(y, mNow).split(" ")[0]} ${y}` : `${nombreMes(meses[0].y, meses[0].m)} – ${nombreMes(y, mNow)}`;

  return (
    <div className="reporte" ref={refR} onTouchStart={tDown} onTouchMove={tMove} onTouchEnd={() => tFin(false)} onTouchCancel={() => tFin(true)}>
      <div className="reporte-top"><button className="back" onClick={onClose}>‹ Cerrar</button></div>
      <div className="reporte-in">
        <h1>Reporte</h1>
        <div className="seg" style={{ marginTop: 12 }}>
          <button className={per === "anio" ? "on" : ""} onClick={() => setPer("anio")}>Este año</button>
          <button className={per === "ultimo" ? "on" : ""} onClick={() => setPer("ultimo")}>Último año</button>
        </div>
        <p className="sub" style={{ marginTop: -6 }}>{etiquetaPer}</p>

        <div className="grid2" style={{ marginTop: 0 }}>
          <div className="card stat"><div className="k">Total gastado</div><div className="v">{eur(totalGasto)}</div></div>
          <div className="card stat"><div className="k">Total recibido</div><div className="v pos">{eur(totalIngresos)}</div></div>
          <div className="card stat"><div className="k">Total ahorrado</div><div className={"v " + (ahorrado >= 0 ? "pos" : "neg")}>{ahorrado >= 0 ? "" : "−"}{eur(Math.abs(ahorrado))}</div></div>
          <div className="card stat"><div className="k">Tasa de ahorro</div><div className={"v " + (tasa !== null && tasa < 0 ? "neg" : "")}>{tasa === null ? "—" : `${tasa.toFixed(0)}%`}</div></div>
        </div>
        <p className="sub" style={{ fontSize: 12.5, margin: "8px 4px 0" }}>Ahorrado = ingresos − gastos del periodo; incluye lo que has invertido. Los Bizum recibidos ya se han restado de los gastos.</p>

        <h2>Mes a mes</h2>
        <div className="card">
          {porMes.map((x) => (
            <div className="cat-bar" key={x.etq}>
              <div className="h"><span style={{ textTransform: "capitalize" }}>{x.etq}</span><b>{eur(x.gasto)}</b></div>
              <div className="track"><i style={{ width: `${Math.max(0, x.gasto / maxMes) * 100}%`, background: "var(--accent)" }} /></div>
              {x.ingreso > 0.005 && <div className="s" style={{ color: "var(--muted)", fontSize: 12, marginTop: 4 }}>Ingresos: {eur(x.ingreso)}</div>}
            </div>
          ))}
          <div className="kv"><span>Media al mes</span><b>{mediaGasto === null ? "—" : eur(mediaGasto)}</b></div>
        </div>

        <h2>Por categoría</h2>
        <div className="card">
          {porCat.length === 0 ? <div className="empty">Sin gastos en este periodo</div> : porCat.map((d) => (
            <div className="cat-bar" key={d.n}>
              <div className="h"><span>{catOf(d.n).e} {nCat(d.n)}</span><b>{eur(d.total)} · {((d.total / totalCat) * 100).toFixed(0)}%</b></div>
              <div className="track"><i style={{ width: `${(d.total / totalCat) * 100}%`, background: catOf(d.n).c }} /></div>
            </div>
          ))}
        </div>

        <h2>Ingresos</h2>
        <div className="card">
          {ingLista.length === 0 && bizum === 0 ? <div className="empty">Sin ingresos en este periodo</div> : (
            <>
              {ingLista.map(([n, v]) => (
                <div className="kv" key={n}><span>{catOf(n).e} {nCat(n)}</span><b className="pos">{eur(v)}</b></div>
              ))}
              {bizum > 0 && <div className="kv"><span>🤝 Bizum recibido <small style={{ color: "var(--muted)" }}>(compensa gastos)</small></span><b>{eur(bizum)}</b></div>}
              <div className="kv"><span>Media de ingresos al mes</span><b>{mediaIngreso === null ? "—" : eur(mediaIngreso)}</b></div>
            </>
          )}
        </div>

        <h2>De un vistazo</h2>
        <div className="card">
          <div className="kv"><span>Gasto medio al día</span><b>{eur(totalGasto / dias)}</b></div>
          <div className="kv"><span>Mes más caro</span><b>{caro ? `${caro.etq} · ${eur0(caro.gasto)}` : "—"}</b></div>
          <div className="kv"><span>Mes más barato</span><b>{barato ? `${barato.etq} · ${eur0(barato.gasto)}` : "—"}</b></div>
          <div className="kv"><span>Categoría que más pesa</span><b>{porCat[0] ? `${catOf(porCat[0].n).e} ${nCat(porCat[0].n)} · ${((porCat[0].total / totalCat) * 100).toFixed(0)}%` : "—"}</b></div>
          <div className="kv"><span>Aportado a inversiones</span><b>{eur(invertido)}</b></div>
          <div className="kv"><span>Movimientos registrados</span><b>{enPer.length}</b></div>
        </div>

        {top.length > 0 && (
          <>
            <h2>Mayores gastos</h2>
            <div className="card" style={{ padding: "4px 16px" }}>
              {top.map((g) => <FilaGasto key={g.id} g={g} conFecha />)}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- pestaña AJUSTES ---------- */

const TEMAS = [
  { id: "oscuro", n: "Oscuro", bg: "#0f1222", card: "#1a1e36", ac: "#7c5cff" },
  { id: "claro", n: "Claro", bg: "#f3f4fa", card: "#ffffff", ac: "#6a4cf0" },
  { id: "medianoche", n: "Medianoche", bg: "#000000", card: "#141418", ac: "#19c3a6" },
];

const EMOJIS = ["❤️","💕","🎁","🌹","🎬","🎮","🍻","🍕","🍽️","☕","🎵","✈️","💪","🏃","🧘","💊","🩺","🦷","👕","👟","👜","🕶️","💄","✨","🛒","🧾","🚗","⛽","🚆","🏠","📱","💻","📚","🎓","🐶","🌴","🎉","💼","🤝","💰","🏦","📈"];

// primer carácter visible (un emoticono puede ocupar varios códigos)
const primero = (t) => {
  if (typeof Intl !== "undefined" && Intl.Segmenter) {
    const it = new Intl.Segmenter("es", { granularity: "grapheme" }).segment(t)[Symbol.iterator]().next();
    return it.done ? "" : it.value.segment;
  }
  return Array.from(t)[0] || "";
};

const COLORES = ["#ff6b81", "#7c5cff", "#3ddc97", "#ffb347", "#38d6c4", "#f06bd9", "#4b9bff", "#e5c07b"];

function EditarEtiqueta({ base, actual, otros, nueva, tipo, nAfectados, puedeBorrar, destinoN, onSave, onBorrar, onClose }) {
  const custom = nueva || !base;
  const [nombre, setNombre] = useState(actual.nombre);
  const [emoji, setEmoji] = useState(actual.e);
  const [color, setColor] = useState(actual.c);
  const [borrando, setBorrando] = useState(false);
  const dup = otros.some((o) => o.toLowerCase() === nombre.trim().toLowerCase());
  const valido = nombre.trim().length > 0 && !dup && !!emoji;
  const submit = (e) => { e.preventDefault(); if (valido) onSave({ n: nombre.trim(), e: emoji, c: color }); };
  const destino = destinoN;
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="sheet-head">
          <div className="ico" style={{ background: color + "26", fontSize: 26 }}>{emoji || "❔"}</div>
          <div>
            <h3 style={{ margin: 0 }}>{nombre.trim() || "Sin nombre"}</h3>
            {nueva && <div className="s" style={{ color: "var(--muted)", fontSize: 13 }}>Nueva categoría de {tipo === "ingreso" ? "ingresos" : "gastos"}</div>}
          </div>
        </div>
        <label className="field"><span>Nombre</span>
          <input value={nombre} maxLength={20} autoFocus={!!nueva} onChange={(e) => setNombre(e.target.value)} />
        </label>
        {dup && <p className="sub" style={{ color: "var(--bad)", margin: "-6px 0 10px", fontSize: 13 }}>Ya tienes otra etiqueta con ese nombre.</p>}
        <div className="field"><span>Emoticono</span>
          <div className="chips" style={{ marginBottom: 8 }}>
            {EMOJIS.map((x) => (
              <button type="button" key={x} className={"chip emo " + (emoji === x ? "on" : "")} onClick={() => setEmoji(x)}>{x}</button>
            ))}
          </div>
          <input value="" placeholder="…o escribe / pega el tuyo" onChange={(e) => { const v = primero(e.target.value.trim()); if (v) setEmoji(v); }} />
        </div>
        {custom && (
          <div className="field"><span>Color</span>
            <div className="swatches">
              {COLORES.map((x) => (
                <button type="button" key={x} className={color === x ? "on" : ""} style={{ background: x }} onClick={() => setColor(x)} aria-label={x} />
              ))}
            </div>
          </div>
        )}
        <button className="btn" style={{ marginTop: 14 }} disabled={!valido}>{nueva ? "Crear categoría" : "Guardar"}</button>
        {!custom && (
          <button type="button" className="btn ghost" style={{ marginTop: 10 }} onClick={() => onSave(null)}>Restaurar original ({base.e} {base.n})</button>
        )}
        {!nueva && puedeBorrar && (
          !borrando ? (
            <button type="button" className="btn danger" style={{ marginTop: 10 }} onClick={() => setBorrando(true)}>Borrar categoría</button>
          ) : (
            <div className="card" style={{ marginTop: 10, background: "var(--card2)" }}>
              <b>¿Borrar “{actual.nombre}”?</b>
              <p className="sub" style={{ fontSize: 13, margin: "6px 0 12px" }}>
                {nAfectados > 0 ? `Sus ${nAfectados} movimientos pasarán a ${destino}. ` : ""}También se borran las reglas que apuntaban a ella. Podrás recuperarla desde esta misma pantalla.
              </p>
              <button type="button" className="btn danger" onClick={onBorrar}>Sí, borrar</button>
            </div>
          )
        )}
        <button type="button" className="btn ghost" style={{ marginTop: 10 }} onClick={onClose}>Cancelar</button>
      </form>
    </div>
  );
}

const diasDesde = (f) => Math.floor((Date.now() - new Date(f + "T00:00:00").getTime()) / 864e5);

function Subpagina({ titulo, onBack, children }) {
  return (
    <div className="screen">
      <button className="back" onClick={onBack}>‹ Ajustes</button>
      <h1>{titulo}</h1>
      {children}
    </div>
  );
}

function PaginaTema({ tema, setTema }) {
  return (
    <div className="temas" style={{ marginTop: 16 }}>
      {TEMAS.map((t) => (
        <button key={t.id} className={"tema " + (tema === t.id ? "on" : "")} onClick={() => setTema(t.id)}>
          <span className="mini" style={{ background: t.bg }}>
            <i style={{ background: t.card }} /><i style={{ background: t.card, width: "60%" }} />
            <b style={{ background: t.ac }} />
          </span>
          {t.n}
        </button>
      ))}
    </div>
  );
}

function PaginaEtiquetas({ movs, etiquetas, setEtiquetas, catsExtra, setCatsExtra, catsBorradas, setCatsBorradas, onBorrarCat }) {
  const [editando, setEditando] = useState(null); // { c, base, tipo, nueva }
  const grupos = [["Gastos", "gasto", CATS, BASE_CATS], ["Ingresos", "ingreso", INGRESO_CATS, BASE_INGRESO], ["Inversión", "inversion", [CAT_INVERSION], [BASE_INVERSION]]];
  const todas = [...CATS, ...INGRESO_CATS, CAT_INVERSION];

  const guardar = (v) => {
    const { c, base, tipo, nueva } = editando;
    if (nueva) {
      setCatsExtra([...catsExtra, { n: "x" + Date.now().toString(36), nombre: v.n, e: v.e, c: v.c, tipo }]);
    } else if (!base) {
      setCatsExtra(catsExtra.map((x) => (x.n === c.n ? { ...x, nombre: v.n, e: v.e, c: v.c } : x)));
    } else {
      const nuevo = { ...etiquetas };
      if (!v || (v.n === base.n && v.e === base.e)) delete nuevo[base.n];
      else nuevo[base.n] = { n: v.n, e: v.e };
      setEtiquetas(nuevo);
    }
    setEditando(null);
  };

  return (
    <>
      <p className="sub" style={{ marginTop: 4 }}>Cambia el nombre y el emoticono de cualquier categoría, bórrala o crea las tuyas. Los movimientos que ya tienes se actualizan solos.</p>
      {grupos.map(([titulo, tipo, lista, bases]) => (
        <div key={titulo}>
          <div className="dia">{titulo}</div>
          <div className="card" style={{ padding: "4px 16px", marginBottom: 12 }}>
            {lista.map((c) => {
              const base = bases.find((b) => b.n === c.n);
              return (
                <div key={c.n} className="row click" role="button" onClick={() => setEditando({ c, base, tipo })}>
                  <div className="ico" style={{ background: c.c + "26" }}>{c.e}</div>
                  <div className="mid">
                    <div className="t">{c.nombre}</div>
                    {base ? c.nombre !== base.n && <div className="s">Original: {base.n}</div> : <div className="s">Creada por ti</div>}
                  </div>
                  <span style={{ color: "var(--muted)" }}>›</span>
                </div>
              );
            })}
            {tipo !== "inversion" && (
              <div className="row click" role="button" onClick={() => setEditando({
                c: { nombre: "", e: "✨", c: COLORES[catsExtra.length % COLORES.length] }, tipo, nueva: true,
              })}>
                <div className="ico" style={{ background: "var(--card2)" }}>＋</div>
                <div className="mid"><div className="t" style={{ color: "var(--accent2)" }}>Nueva categoría</div></div>
              </div>
            )}
          </div>
        </div>
      ))}

      {catsBorradas.length > 0 && (
        <>
          <div className="dia">Borradas</div>
          <div className="card" style={{ padding: "4px 16px", marginBottom: 12 }}>
            {catsBorradas.map((id) => {
              const b = [...BASE_CATS, ...BASE_INGRESO].find((x) => x.n === id);
              return b && (
                <div key={id} className="row click" role="button" onClick={() => setCatsBorradas(catsBorradas.filter((x) => x !== id))}>
                  <div className="ico" style={{ background: b.c + "26" }}>{b.e}</div>
                  <div className="mid"><div className="t">{b.n}</div><div className="s">Toca para recuperarla</div></div>
                  <span style={{ color: "var(--accent2)" }}>↩</span>
                </div>
              );
            })}
          </div>
        </>
      )}

      {editando && (
        <EditarEtiqueta
          key={editando.c.n || "nueva"} base={editando.base} actual={editando.c} nueva={editando.nueva} tipo={editando.tipo}
          otros={todas.filter((c) => c.n !== editando.c.n).map((c) => c.nombre)}
          nAfectados={movs.filter((m) => m.categoria === editando.c.n).length}
          puedeBorrar={editando.tipo !== "inversion" && (editando.tipo === "ingreso" ? INGRESO_CATS : CATS).length > 1}
          destinoN={nCat(fallbackDe(editando.tipo, (editando.tipo === "ingreso" ? INGRESO_CATS : CATS).filter((c) => c.n !== editando.c.n)))}
          onSave={guardar}
          onBorrar={() => { onBorrarCat(editando.c.n); setEditando(null); }}
          onClose={() => setEditando(null)}
        />
      )}
    </>
  );
}

const CLAVES_COPIA = ["gastos", "inversiones", "efectivoBase", "reglas", "vistos", "etiquetas", "catsExtra", "catsBorradas", "perfilesBanco", "vistosInfo", "tema"];

// Mezcla: se conserva todo lo que ya tienes y se añade de la copia lo que falta.
// Si algo está en los dos sitios (mismo id o misma regla), manda lo de la app.
function mezclar(a, b) {
  const unir = (x, y, k) => {
    const ya = new Set(x.map((i) => i[k]));
    const nuevos = (y || []).filter((i) => !ya.has(i[k]));
    return [[...x, ...nuevos], nuevos.length];
  };
  const [gastos, ng] = unir(a.gastos, b.gastos, "id");
  const [inversiones, ni] = unir(a.inversiones, b.inversiones, "id");
  const [catsExtra, nc] = unir(a.catsExtra, b.catsExtra, "n");
  const reglas = { ...(b.reglas || {}), ...a.reglas };
  const nr = Object.keys(reglas).length - Object.keys(a.reglas).length;
  const vistos = [...new Set([...a.vistos, ...(b.vistos || [])])];
  const etiquetas = { ...(b.etiquetas || {}), ...a.etiquetas };
  gastos.sort((x, y) => y.fecha.localeCompare(x.fecha));
  return {
    datos: { gastos, inversiones, efectivoBase: a.efectivoBase, reglas, vistos, etiquetas, catsExtra, catsBorradas: a.catsBorradas, perfilesBanco: { ...(b.perfilesBanco || {}), ...(a.perfilesBanco || {}) }, vistosInfo: { ...(b.vistosInfo || {}), ...(a.vistosInfo || {}) }, tema: a.tema },
    nuevos: { gastos: ng, repetidos: (b.gastos || []).length - ng, inversiones: ni, reglas: nr, categorias: nc },
  };
}

function validarCopia(j) {
  const d = j && j.app === "fintrack" && j.datos;
  if (!d || typeof d !== "object") throw new Error("Este archivo no es una copia de Fintrack.");
  const arr = (x) => x === undefined || Array.isArray(x);
  const obj = (x) => x === undefined || (x && typeof x === "object" && !Array.isArray(x));
  if (!arr(d.gastos) || !arr(d.inversiones) || !arr(d.vistos) || !arr(d.catsExtra) || !obj(d.reglas) || !obj(d.etiquetas)
      || (d.efectivoBase !== undefined && typeof d.efectivoBase !== "number")) throw new Error("La copia está dañada o tiene un formato que no reconozco.");
  if ((d.gastos || []).some((g) => !g || typeof g.fecha !== "string" || typeof g.importe !== "number")) throw new Error("La copia está dañada: hay movimientos incompletos.");
  return j;
}

function PaginaCopia({ datos, ultima, setUltima }) {
  const [msg, setMsg] = useState(null);
  const [pend, setPend] = useState(null);
  const [seguro, setSeguro] = useState(false);

  async function exportar() {
    setMsg(null);
    const dia = hoy();
    const contenido = JSON.stringify({ app: "fintrack", version: 1, fecha: new Date().toISOString(), datos }, null, 1);
    const file = new File([contenido], `fintrack-${dia}.json`, { type: "application/json" });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "Copia de Fintrack" });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(file); a.download = file.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
      setUltima(dia);
      setMsg({ ok: true, t: "Copia creada. Guárdala en Archivos (iCloud Drive) para tenerla a salvo." });
    } catch (e) {
      if (e && e.name !== "AbortError") setMsg({ ok: false, t: "No he podido crear la copia." });
    }
  }

  async function elegir(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setMsg(null); setSeguro(false);
    try { setPend(validarCopia(JSON.parse(await f.text()))); }
    catch (err) { setPend(null); setMsg({ ok: false, t: err.message && !(err instanceof SyntaxError) ? err.message : "No he podido leer el archivo." }); }
  }

  function restaurar(datosFinal) {
    CLAVES_COPIA.forEach((k) => {
      const v = datosFinal[k];
      if (v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v));
    });
    localStorage.removeItem("borrador");
    location.reload();
  }

  const aviso = ultima === null ? "Aún no has hecho ninguna copia." : (() => {
    const d = diasDesde(ultima);
    return d <= 0 ? "Última copia: hoy." : `Última copia: hace ${d} ${d === 1 ? "día" : "días"}.`;
  })();
  const vieja = ultima === null || diasDesde(ultima) > 30;

  return (
    <>
      <p className="sub" style={{ marginTop: 4 }}>
        Tus datos viven solo en este navegador: si borras los datos de Safari o cambias de móvil, se pierden. Una copia en un archivo los protege.
      </p>

      <div className="card">
        <b>Exportar</b>
        <p className="sub" style={{ margin: "6px 0 12px", fontSize: 13 }}>
          {datos.gastos.length} movimientos, {datos.inversiones.length} inversiones y {Object.keys(datos.reglas).length} reglas. No incluye el código de privacidad.
        </p>
        <button className="btn" onClick={exportar}>Crear copia de seguridad</button>
        <p className="sub" style={{ margin: "10px 0 0", fontSize: 12.5, color: vieja ? "#ffb347" : undefined }}>{aviso}</p>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <b>Importar</b>
        <p className="sub" style={{ margin: "6px 0 12px", fontSize: 13 }}>Restaura una copia, sustituyendo o mezclando con lo que tienes.</p>
        <label className="btn ghost" style={{ display: "block", textAlign: "center" }}>
          Elegir archivo de copia
          <input type="file" accept=".json,application/json" onChange={elegir} style={{ display: "none" }} />
        </label>
      </div>

      {pend && (() => {
        const mz = mezclar(datos, pend.datos);
        const n = mz.nuevos;
        return (
          <div className="card" style={{ marginTop: 12 }}>
            <b>Copia del {new Date(pend.fecha || Date.now()).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}</b>
            <p className="sub" style={{ margin: "6px 0 14px", fontSize: 13 }}>
              Contiene {(pend.datos.gastos || []).length} movimientos, {(pend.datos.inversiones || []).length} inversiones y {Object.keys(pend.datos.reglas || {}).length} reglas. Ahora tienes {datos.gastos.length} movimientos. ¿Qué quieres hacer?
            </p>

            <div className="opcion">
              <b>Mezclar con lo que tengo</b>
              <p className="sub" style={{ margin: "4px 0 10px", fontSize: 13 }}>
                Se queda todo lo tuyo y se añade lo que falte: {n.gastos} movimientos, {n.inversiones} inversiones, {n.reglas} reglas y {n.categorias} categorías propias nuevas
                {n.repetidos > 0 ? ` (${n.repetidos} movimientos de la copia ya los tienes y no se repiten)` : ""}. Si algo está en los dos sitios, manda lo de la app. El saldo inicial y el tema no cambian.
              </p>
              <button className="btn" onClick={() => restaurar(mz.datos)}>Mezclar</button>
            </div>

            <div className="opcion" style={{ marginTop: 12 }}>
              <b>Sustituir todo</b>
              <p className="sub" style={{ margin: "4px 0 10px", fontSize: 13 }}>Borra lo que tienes ahora y deja exactamente lo de la copia.</p>
              <button className="btn danger" onClick={() => (seguro ? restaurar(pend.datos) : setSeguro(true))}>{seguro ? "¿Seguro? Sustituir mis datos" : "Sustituir todo"}</button>
            </div>

            <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => { setPend(null); setSeguro(false); }}>Cancelar</button>
          </div>
        );
      })()}

      {msg && <div className="note" style={{ color: msg.ok ? "var(--good)" : "var(--bad)", marginTop: 12 }}>{msg.t}</div>}
    </>
  );
}

function PaginaPin({ pin, setPin }) {
  const [paso, setPaso] = useState("actual");
  const [temp, setTemp] = useState("");
  return (
    <div style={{ marginTop: 28 }}>
      {paso === "actual" && <PinPad key="a" titulo="Código actual" sub="Introduce el código que usas ahora" onCompleto={(c) => (c === pin ? (setPaso("nuevo"), true) : false)} />}
      {paso === "nuevo" && <PinPad key="n" titulo="Código nuevo" sub="Elige 4 dígitos" onCompleto={(c) => { setTemp(c); setPaso("repetir"); return true; }} />}
      {paso === "repetir" && (
        <>
          <PinPad key="r" titulo="Repite el código nuevo" sub="Para confirmar que no te has equivocado" onCompleto={(c) => (c === temp ? (setPin(c), setPaso("hecho"), true) : false)} />
          <button className="btn ghost" style={{ marginTop: 16 }} onClick={() => setPaso("nuevo")}>Volver a elegirlo</button>
        </>
      )}
      {paso === "hecho" && (
        <div className="card">
          <b>✓ Código cambiado</b>
          <p className="sub" style={{ margin: "6px 0 0", fontSize: 13 }}>Ya puedes usar el código nuevo para ver tu dinero. Recuerda que es solo un candado de privacidad, no cifra los datos.</p>
        </div>
      )}
    </div>
  );
}

function EditarRegla({ nombre, regla, onSave, onDelete, onClose }) {
  const [tipo, setTipo] = useState(regla.accion === "ignorar" ? "gasto" : regla.tipo);
  const [sel, setSel] = useState(regla.accion === "ignorar" ? "__ignorar" : regla.categoria);
  const lista = tipo === "ingreso" ? INGRESO_CATS : CATS;
  const [seguro, setSeguro] = useState(false);
  const guardar = (e) => {
    e.preventDefault();
    onSave(sel === "__ignorar" ? { accion: "ignorar" } : { accion: "categoria", categoria: catValida(sel, tipo), tipo });
  };
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={guardar}>
        <h3 style={{ margin: "0 0 2px" }}>{nombre}</h3>
        <div className="s" style={{ color: "var(--muted)", fontSize: 13, marginBottom: 16 }}>Qué hacer cuando aparezca en un extracto</div>
        {regla.accion === "ignorar" && sel !== "__ignorar" && (
          <div className="seg" style={{ marginBottom: 14 }}>
            <button type="button" className={tipo === "gasto" ? "on" : ""} onClick={() => { setTipo("gasto"); setSel(CATS[0].n); }}>Gasto</button>
            <button type="button" className={tipo === "ingreso" ? "on" : ""} onClick={() => { setTipo("ingreso"); setSel(INGRESO_CATS[0].n); }}>Ingreso</button>
          </div>
        )}
        <div className="chips">
          {sel !== "__ignorar" || regla.accion !== "ignorar" ? lista.map((c) => (
            <button type="button" key={c.n} className={"chip " + (sel === c.n ? "on" : "")} onClick={() => setSel(c.n)}>{c.e} {c.nombre}</button>
          )) : (
            <>
              <button type="button" className="chip" onClick={() => { setTipo("gasto"); setSel(CATS[0].n); }}>Asignar categoría de gasto…</button>
              <button type="button" className="chip" onClick={() => { setTipo("ingreso"); setSel(INGRESO_CATS[0].n); }}>Asignar categoría de ingreso…</button>
            </>
          )}
          <button type="button" className={"chip " + (sel === "__ignorar" ? "on" : "")} onClick={() => setSel("__ignorar")}>🚫 Ignorar siempre</button>
        </div>
        <button className="btn">Guardar</button>
        <button type="button" className="btn danger" style={{ marginTop: 10 }} onClick={() => (seguro ? onDelete() : setSeguro(true))}>{seguro ? "¿Seguro? Borrar regla" : "Borrar regla"}</button>
        <button type="button" className="btn ghost" style={{ marginTop: 10 }} onClick={onClose}>Cancelar</button>
      </form>
    </div>
  );
}

const infoVisto = (i) => ({ f: i.fecha, n: i.titulo || i.nombre, i: i.importe, e: i.estado });

function PaginaImportados({ vistos, setVistos, movs, info, setInfo }) {
  const enApp = new Set(movs.filter((m) => String(m.id).startsWith("tr-")).map((m) => String(m.id).slice(3)));
  const [seguro, setSeguro] = useState(false);
  const ETQ = { importar: "Apuntado en la app", ignorar: "Ignorado", duda: "Sin decidir", duplicado: "Duplicado" };
  const filas = vistos.map((id) => {
    const m = movs.find((x) => x.id === "tr-" + id);
    const i = info[id];
    if (m) return { id, n: m.titulo || m.nota || "Movimiento", f: m.fecha, imp: m.tipo === "gasto" ? -m.importe : m.importe, est: "En la app", activo: true };
    if (i) return { id, n: i.n, f: i.f, imp: i.i, est: ETQ[i.e] || "Importado", activo: false };
    return { id, n: "Sin detalles", f: "", imp: null, est: "Importado antes de poder verse", activo: false };
  }).sort((a, b) => (b.f || "").localeCompare(a.f || ""));
  const olvidables = filas.filter((f) => !f.activo).length;
  const olvidar = (id) => {
    setVistos(vistos.filter((v) => v !== id));
    const n = { ...info }; delete n[id]; setInfo(n);
  };
  return (
    <>
      <p className="sub" style={{ fontSize: 14, lineHeight: 1.45 }}>
        Para no apuntar dos veces lo mismo, la app recuerda los movimientos de los extractos que ya has importado, incluidos los que ignoraste, aunque luego los borres.
        Si vuelves a subir un CSV y algo sale como “Duplicado”, olvídalo aquí y se podrá importar de nuevo.
      </p>
      <div className="card"><b>{filas.length}</b> recordados · <b>{olvidables}</b> se pueden olvidar</div>
      <button className="btn danger" style={{ margin: "14px 0 6px" }} disabled={!olvidables} onClick={() => {
        if (!seguro) { setSeguro(true); return; }
        const quitar = new Set(filas.filter((f) => !f.activo).map((f) => f.id));
        setVistos(vistos.filter((v) => !quitar.has(v)));
        setInfo(Object.fromEntries(Object.entries(info).filter(([k]) => !quitar.has(k))));
        setSeguro(false);
      }}>
        {seguro ? "¿Seguro? Olvidar todos" : "Olvidar todos los que ya no tengo en la app"}
      </button>
      {filas.length > 0 && (
        <div className="card" style={{ padding: "4px 16px", marginTop: 12 }}>
          {filas.map((f) => (
            <div key={f.id} className="row">
              <div className="mid">
                <div className="t">{f.n}</div>
                <div className="s">{f.f ? fechaCorta(f.f) + " · " : ""}{f.est}</div>
              </div>
              {f.imp !== null && <div className={"amt " + (f.imp < 0 ? "" : "pos")}>{f.imp < 0 ? "−" : "+"}{eur(Math.abs(f.imp))}</div>}
              {f.activo
                ? <span style={{ width: 70 }} />
                : <button className="chip" style={{ marginLeft: 10 }} onClick={() => olvidar(f.id)}>Olvidar</button>}
            </div>
          ))}
        </div>
      )}
      <p className="sub" style={{ fontSize: 12.5, marginTop: 10 }}>Los que siguen en tu app no se pueden olvidar mientras existan: si no, se apuntarían dos veces al volver a subir el CSV.</p>
    </>
  );
}

function PaginaReglas({ reglas, setReglas, movs }) {
  const [editando, setEditando] = useState(null);
  const [menu, setMenu] = useState(false);
  const [todas, setTodas] = useState(false);
  const [seleccion, setSeleccion] = useState(null);
  const nombreDe = (clave) => {
    const m = movs.find((x) => x.comercio === clave);
    return m ? m.titulo || m.nota || clave : clave.charAt(0) + clave.slice(1).toLowerCase();
  };
  const lista = Object.entries(reglas)
    .map(([clave, r]) => ({ clave, r, nombre: nombreDe(clave) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const quitar = (clave) => { const n = { ...reglas }; delete n[clave]; setReglas(n); setEditando(null); };

  return (
    <>
      <p className="sub" style={{ marginTop: 4 }}>
        La app las aprende cuando marcas “Recordar” al importar un extracto o cuando corriges la categoría de un movimiento importado. Toca una para cambiarla. Cambiar o borrar una regla no toca los movimientos que ya tienes: solo afecta a los próximos extractos.
      </p>
      {lista.length === 0 ? (
        <div className="empty">Aún no hay reglas aprendidas</div>
      ) : (
        <>
          <div className="card" style={{ padding: "4px 16px" }}>
            {lista.map(({ clave, r, nombre }) => {
              const c = r.accion === "ignorar" ? null : catOf(r.categoria);
              return (
                <div key={clave} className={"row click " + (seleccion?.has(clave) ? "selec" : "")} role="button" onClick={() => {
                  if (!seleccion) return setEditando({ clave, r, nombre });
                  const n = new Set(seleccion); n.has(clave) ? n.delete(clave) : n.add(clave); setSeleccion(n);
                }}>
                  {seleccion && <div className={"cbox " + (seleccion.has(clave) ? "on" : "")}>{seleccion.has(clave) ? "✓" : ""}</div>}
                  <div className="ico" style={{ background: c ? c.c + "26" : "#8d93b826" }}>{c ? c.e : "🚫"}</div>
                  <div className="mid">
                    <div className="t">{nombre}</div>
                    <div className="s">{c ? `${r.tipo === "ingreso" ? "Ingreso" : "Gasto"} → ${c.nombre}` : "Se ignora siempre"}</div>
                  </div>
                  {!seleccion && <span style={{ color: "var(--muted)" }}>›</span>}
                </div>
              );
            })}
          </div>
          {!seleccion && <button className="btn danger" style={{ marginTop: 16 }} onClick={() => setMenu(true)}>🗑 Borrar reglas</button>}
          {seleccion && (
            <div className="selbar">
              <span>{seleccion.size} seleccionadas</span>
              <button className="btn ghost" onClick={() => setSeleccion(null)}>Cancelar</button>
              <BorrarSel n={seleccion.size} onBorrar={() => {
                const n = { ...reglas }; seleccion.forEach((k) => delete n[k]); setReglas(n); setSeleccion(null);
              }} />
            </div>
          )}
          {menu && (
            <div className="sheet-bg" onClick={() => { setMenu(false); setTodas(false); }}>
              <div className="sheet" onClick={(e) => e.stopPropagation()}>
                {!todas ? (
                  <>
                    <h3 style={{ margin: "0 0 12px" }}>Borrar reglas</h3>
                    <button className="btn ghost" onClick={() => { setMenu(false); setSeleccion(new Set()); }}>☑️ Elegir cuáles borrar</button>
                    <button className="btn danger" style={{ marginTop: 10 }} onClick={() => setTodas(true)}>Borrar todas las reglas ({lista.length})</button>
                    <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => setMenu(false)}>Cancelar</button>
                  </>
                ) : (
                  <>
                    <h3 style={{ margin: "0 0 6px" }}>¿Borrar las {lista.length} reglas?</h3>
                    <p className="sub" style={{ fontSize: 13, margin: "0 0 14px" }}>No toca los movimientos que ya tienes: la próxima vez la app volverá a preguntarte.</p>
                    <button className="btn danger" onClick={() => { setReglas({}); setTodas(false); setMenu(false); }}>Sí, borrar todas</button>
                    <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => { setTodas(false); setMenu(false); }}>Cancelar</button>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {editando && (
        <EditarRegla
          key={editando.clave} nombre={editando.nombre} regla={editando.r}
          onSave={(r) => { setReglas({ ...reglas, [editando.clave]: r }); setEditando(null); }}
          onDelete={() => quitar(editando.clave)}
          onClose={() => setEditando(null)}
        />
      )}
    </>
  );
}

function Ajustes({ sec, setSec, tema, setTema, etiquetas, setEtiquetas, catsExtra, setCatsExtra, catsBorradas, setCatsBorradas, onBorrarCat, movs, datosCopia, ultimaCopia, setUltimaCopia, pin, setPin, reglas, setReglas, vistos, setVistos, vistosInfo, setVistosInfo }) {
  const volver = () => setSec(null);
  const temaN = (TEMAS.find((t) => t.id === tema) || TEMAS[0]).n;
  const nCats = CATS.length + INGRESO_CATS.length + 1;

  if (sec === "tema") return <Subpagina titulo="Tema" onBack={volver}><PaginaTema tema={tema} setTema={setTema} /></Subpagina>;
  if (sec === "etiquetas") return (
    <Subpagina titulo="Categorías" onBack={volver}>
      <PaginaEtiquetas movs={movs} etiquetas={etiquetas} setEtiquetas={setEtiquetas} catsExtra={catsExtra} setCatsExtra={setCatsExtra} catsBorradas={catsBorradas} setCatsBorradas={setCatsBorradas} onBorrarCat={onBorrarCat} />
    </Subpagina>
  );
  if (sec === "copia") return <Subpagina titulo="Copia de seguridad" onBack={volver}><PaginaCopia datos={datosCopia} ultima={ultimaCopia} setUltima={setUltimaCopia} /></Subpagina>;
  if (sec === "pin") return <Subpagina titulo="Código de privacidad" onBack={volver}><PaginaPin pin={pin} setPin={setPin} /></Subpagina>;
  if (sec === "importados") return <Subpagina titulo="Extractos importados" onBack={volver}><PaginaImportados vistos={vistos} setVistos={setVistos} movs={movs} info={vistosInfo} setInfo={setVistosInfo} /></Subpagina>;
  if (sec === "reglas") return <Subpagina titulo="Reglas aprendidas" onBack={volver}><PaginaReglas reglas={reglas} setReglas={setReglas} movs={movs} /></Subpagina>;

  const dias = ultimaCopia === null ? null : diasDesde(ultimaCopia);
  const items = [
    ["tema", "🎨", "Tema", temaN],
    ["etiquetas", "🏷️", "Categorías", `${nCats} categorías`],
    ["reglas", "🧠", "Reglas aprendidas", `${Object.keys(reglas).length} guardadas`],
    ["importados", "🧾", "Extractos importados", `${vistos.length} recordados`],
    ["copia", "💾", "Copia de seguridad", dias === null ? "Aún sin copias" : dias <= 0 ? "Última: hoy" : `Última: hace ${dias} ${dias === 1 ? "día" : "días"}`],
    ["pin", "🔒", "Código de privacidad", "Cambiar el código"],
  ];
  return (
    <div className="screen">
      <h1>Ajustes</h1>
      <p className="sub">Personaliza la app a tu gusto</p>
      <div className="card" style={{ padding: "4px 16px" }}>
        {items.map(([id, e, t, sub]) => (
          <div key={id} className="row click" role="button" onClick={() => setSec(id)}>
            <div className="ico" style={{ background: "var(--card2)" }}>{e}</div>
            <div className="mid"><div className="t">{t}</div><div className="s">{sub}</div></div>
            <span style={{ color: "var(--muted)" }}>›</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- código de privacidad y ventana de cartera ---------- */

function PinPad({ titulo, sub, onCompleto }) {
  const [d, setD] = useState("");
  const [err, setErr] = useState(false);

  function tecla(k) {
    if (err) return;
    if (k === "←") return setD(d.slice(0, -1));
    if (d.length >= 4) return;
    const n = d + k;
    setD(n);
    if (n.length === 4 && !onCompleto(n)) {
      setErr(true);
      setTimeout(() => { setErr(false); setD(""); }, 550);
    }
  }

  return (
    <>
      <h3 style={{ textAlign: "center", marginBottom: 4 }}>{titulo}</h3>
      <p className="sub" style={{ textAlign: "center" }}>{sub}</p>
      <div className={"pin-dots " + (err ? "err" : "")}>
        {[0, 1, 2, 3].map((i) => <i key={i} className={i < d.length ? "on" : ""} />)}
      </div>
      <div className="keypad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "←"].map((k, i) =>
          k === "" ? <span key={i} /> : <button key={i} type="button" onClick={() => tecla(k)}>{k}</button>
        )}
      </div>
    </>
  );
}

function PinSheet({ pin, onOk, onClose }) {
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <PinPad titulo="Introduce el código" sub="Para ver tu dinero" onCompleto={(c) => (c === pin ? (onOk(), true) : false)} />
        <button type="button" className="btn ghost" style={{ marginTop: 16 }} onClick={onClose}>Cancelar</button>
      </div>
    </div>
  );
}

function CarteraSheet({ patrimonio, efectivo, invValor, base, ingresos, gastos, aportado, onSaveBase, onClose }) {
  const [b, setB] = useState(String(base).replace(".", ","));
  const nb = parseFloat(String(b).replace(",", "."));
  const cambiado = !isNaN(nb) && nb !== base;
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>Mi cartera</h3>
        <div className="hero">
          <div className="label">Dinero total</div>
          <div className="big">{eur(patrimonio)}</div>
        </div>

        <div className="card" style={{ marginTop: 12 }}>
          <div className="kv"><span>💶 Efectivo</span><b>{eur(efectivo)}</b></div>
          <div className="kv"><span>📈 Inversiones</span><b>{eur(invValor)}</b></div>
        </div>

        <h2 style={{ fontSize: 15, margin: "20px 0 8px" }}>Cómo se calcula el efectivo</h2>
        <div className="card">
          <label className="field" style={{ marginBottom: 12 }}>
            <span>Saldo inicial (editable)</span>
            <input inputMode="decimal" value={b} onChange={(e) => setB(e.target.value)} />
          </label>
          <div className="kv"><span>+ Ingresos registrados</span><b className="pos">{eur(ingresos)}</b></div>
          <div className="kv"><span>− Gastos registrados</span><b className="neg">{eur(gastos)}</b></div>
          <div className="kv"><span>− Aportado a inversiones</span><b className="neg">{eur(aportado)}</b></div>
        </div>

        <button className="btn" style={{ marginTop: 14 }} disabled={!cambiado} onClick={() => onSaveBase(nb)}>Guardar saldo inicial</button>
        <button className="btn ghost" style={{ marginTop: 10 }} onClick={onClose}>Cerrar</button>
      </div>
    </div>
  );
}

/* ---------- App ---------- */

export default function App() {
  // Feedback al tocar: el botón se encoge al instante y se mantiene un instante aunque sueltes rápido
  // (en iOS, :active solo se activa si hay un listener de touch; esto lo hace fiable)
  useEffect(() => {
    const SEL = ".btn, .btn-top, .stat.cartera, .chip, .seg button, .tabbar button, .mini-btn, .nav-m button, .tema, .back, .keypad button";
    const activos = new Map();
    const down = (e) => {
      const el = e.target.closest && e.target.closest(SEL);
      if (!el || el.disabled) return;
      el.classList.add("pulsado");
      activos.set(el, performance.now());
    };
    const up = () => {
      activos.forEach((t0, el) => {
        activos.delete(el);
        setTimeout(() => el.classList.remove("pulsado"), Math.max(0, 130 - (performance.now() - t0)));
      });
    };
    document.addEventListener("pointerdown", down, { passive: true });
    document.addEventListener("pointerup", up, { passive: true });
    document.addEventListener("pointercancel", up, { passive: true });
    document.addEventListener("touchstart", () => {}, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
    };
  }, []);
  const [tab, setTab] = useState("inicio");
  const dirRef = useRef(0);
  const [movsRaw, setMovsRaw] = useLocal("gastos", []);
  const [inversiones, setInversiones] = useLocal("inversiones", []);
  const [efectivoBase, setEfectivoBase] = useLocal("efectivoBase", 0);
  const [reglas, setReglas] = useLocal("reglas", {});
  const [vistos, setVistos] = useLocal("vistos", []);
  const [borrador, setBorrador] = useLocal("borrador", null);
  const [abierto, setAbierto] = useState(null);
  useVentanas();
  const [tema, setTema] = useLocal("tema", "oscuro");
  const [etiquetas, setEtiquetas] = useLocal("etiquetas", {});
  const [catsExtra, setCatsExtra] = useLocal("catsExtra", []);
  const [catsBorradas, setCatsBorradas] = useLocal("catsBorradas", []);
  const [perfiles, setPerfiles] = useLocal("perfilesBanco", {});
  const [vistosInfo, setVistosInfo] = useLocal("vistosInfo", {});
  const [ajKey, setAjKey] = useState(0);
  const [toast, setToast] = useState(null);
  const toastT = useRef(null);
  // tras borrar, durante unos segundos se puede deshacer
  const avisar = (texto, deshacer) => {
    clearTimeout(toastT.current);
    setToast({ texto, deshacer, id: Date.now() });
    toastT.current = setTimeout(() => setToast(null), 6000);
  };
  const [ajSec, setAjSec] = useState(null);
  const [pin, setPin] = useLocal("pin", "0000");
  const [ultimaCopia, setUltimaCopia] = useLocal("ultimaCopia", null);
  aplicarEtiquetas(etiquetas, catsExtra, catsBorradas);
  useEffect(() => {
    document.documentElement.dataset.tema = tema;
    const t = TEMAS.find((x) => x.id === tema) || TEMAS[0];
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t.bg);
  }, [tema]);
  const [itemAbierto, setItemAbierto] = useState(null);

  const [visible, setVisible] = useState(false);
  const [pinCb, setPinCb] = useState(null);
  const [carteraAbierta, setCarteraAbierta] = useState(false);
  const [reporteAbierto, setReporteAbierto] = useState(false);

  // el dinero vuelve a ocultarse al salir de la app
  useEffect(() => {
    const f = () => { if (document.hidden) { setVisible(false); setCarteraAbierta(false); setReporteAbierto(false); } };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);

  // categorías antiguas o inexistentes pasan a la última de su tipo
  const movs = useMemo(
    () => movsRaw.map((g) => {
      const tipo = g.tipo === "ingreso" ? "ingreso" : "gasto";
      // los importados antes de existir el título guardaban el nombre del comercio en la nota
      const viejo = g.comercio && g.titulo === undefined;
      return { ...g, tipo, categoria: catValida(g.categoria, tipo), ...(viejo ? { titulo: g.nota || "", nota: "" } : {}) };
    }),
    [movsRaw]
  );
  const ordenar = (l) => [...l].sort((a, b) => b.fecha.localeCompare(a.fecha));

  const anadirGastos = (nuevos) => {
    const conId = nuevos.map((g, i) => ({ ...g, id: Date.now() + i }));
    setMovsRaw(ordenar([...conId, ...movs]));
  };
  // si corriges la categoría de un movimiento importado, la app recuerda ese comercio
  const guardarGasto = (g) => {
    const antes = movs.find((x) => x.id === g.id);
    if (g.comercio && antes && antes.categoria !== g.categoria) {
      setReglas({ ...reglas, [g.comercio]: { accion: "categoria", categoria: g.categoria, tipo: g.tipo } });
    }
    if (g.inversionId) {
      setInversiones(inversiones.map((i) => (i.id === g.inversionId ? { ...i, invertido: g.importe, fecha: g.fecha } : i)));
    }
    setMovsRaw(ordenar(movs.map((x) => (x.id === g.id ? g : x))));
    setAbierto(null);
  };
  const borrarGasto = (id) => {
    const antes = movsRaw;
    setMovsRaw(movs.filter((g) => g.id !== id));
    setAbierto(null);
    avisar("Movimiento borrado", () => setMovsRaw(antes));
  };

  // ---- importación de extractos ----
  const decidirItem = (it, patch, recordar, pasar) => {
    const { importe, fecha, nota, titulo, ...estadoPatch } = patch;
    let items = borrador.items.map((x) => (x.id === it.id ? { ...x, ...patch } : x));
    if (recordar) {
      const dir = it.importe < 0 ? "gasto" : "ingreso";
      setReglas({
        ...reglas,
        [it.clave]: patch.estado === "ignorar" ? { accion: "ignorar" } : { accion: "categoria", categoria: patch.categoria, tipo: dir },
      });
      // lo mismo para el resto de movimientos por decidir del mismo comercio o persona
      items = items.map((x) =>
        x.id !== it.id && x.clave === it.clave && x.estado === "duda" && (patch.estado === "ignorar" || (x.importe < 0) === (it.importe < 0))
          ? { ...x, ...estadoPatch }
          : x
      );
    }
    if (pasar) {
      // el movimiento entra ya en la app y sale de la lista; si cancelas la importación, se queda
      const x = items.find((i) => i.id === it.id);
      const nuevo = {
        id: "tr-" + x.id, fecha: x.fecha, importe: Math.abs(x.importe), tipo: x.importe < 0 ? "gasto" : "ingreso",
        categoria: x.categoria, titulo: x.titulo || x.nombre, nota: x.nota && x.nota !== x.nombre ? x.nota : "", comercio: x.clave,
        ...(x.compensa ? { compensa: x.compensa } : {}),
      };
      const antes = { m: movsRaw, v: vistos, b: borrador };
      const resto = items.filter((i) => i.id !== it.id);
      setMovsRaw(ordenar([nuevo, ...movs]));
      setVistos([...vistos, x.id]);
      setVistosInfo({ ...vistosInfo, [x.id]: infoVisto(x) });
      setBorrador(resto.length ? { ...borrador, items: resto } : null);
      avisar("Pasado a tus movimientos", () => { setMovsRaw(antes.m); setVistos(antes.v); setBorrador(antes.b); });
    } else setBorrador({ ...borrador, items });
    setItemAbierto(null);
  };

  // quita un movimiento de la lista del extracto (no se apunta en la app)
  const quitarItem = (it) => {
    const antes = borrador;
    const resto = borrador.items.filter((x) => x.id !== it.id);
    setBorrador(resto.length ? { ...borrador, items: resto } : null);
    setItemAbierto(null);
    avisar("Quitado de la lista", () => setBorrador(antes));
  };

  const confirmarImportacion = (b) => {
    const nuevos = b.items
      .filter((i) => i.estado === "importar")
      .map((i) => ({
        id: "tr-" + i.id, fecha: i.fecha, importe: Math.abs(i.importe), tipo: i.importe < 0 ? "gasto" : "ingreso",
        categoria: i.categoria, titulo: i.titulo || i.nombre, nota: i.nota && i.nota !== i.nombre ? i.nota : "", comercio: i.clave,
        ...(i.compensa ? { compensa: i.compensa } : {}),
      }));
    setMovsRaw(ordenar([...nuevos, ...movs]));
    const recordar = b.items.filter((i) => i.estado !== "inversion");
    setVistos([...vistos, ...recordar.map((i) => i.id)]);
    setVistosInfo({ ...vistosInfo, ...Object.fromEntries(recordar.map((i) => [i.id, infoVisto(i)])) });
    setBorrador(null);
  };

  // al borrar movimientos importados se libera su id, para poder volver a importarlos
  const borrarVarios = (ids) => {
    const set = new Set(ids);
    const antesM = movsRaw, antesV = vistos;
    avisar(`${ids.length} ${ids.length === 1 ? "movimiento borrado" : "movimientos borrados"}`, () => { setMovsRaw(antesM); setVistos(antesV); });
    setMovsRaw(movsRaw.filter((m) => !set.has(m.id)));
    const liberados = new Set(ids.filter((id) => String(id).startsWith("tr-")).map((id) => String(id).slice(3)));
    if (liberados.size) setVistos(vistos.filter((v) => !liberados.has(v)));
  };

  // al borrar una categoría, sus movimientos pasan a la categoría general del mismo tipo
  const borrarCategoria = (id) => {
    const tipo = catsExtra.find((x) => x.n === id)?.tipo || (BASE_INGRESO.some((b) => b.n === id) ? "ingreso" : "gasto");
    const resto = (t) => (t === "ingreso" ? INGRESO_CATS : CATS).filter((c) => c.n !== id);
    if (resto(tipo).length === 0) return;
    const destino = fallbackDe(tipo, resto(tipo));
    const destGasto = fallbackDe("gasto", resto("gasto"));
    setMovsRaw(movsRaw.map((m) => ({
      ...m,
      ...(m.categoria === id ? { categoria: destino } : {}),
      ...(m.compensa === id ? { compensa: destGasto } : {}),
    })));
    setReglas(Object.fromEntries(Object.entries(reglas).filter(([, r]) => r.categoria !== id)));
    if (catsExtra.some((x) => x.n === id)) setCatsExtra(catsExtra.filter((x) => x.n !== id));
    else {
      setCatsBorradas([...catsBorradas, id]);
      const et = { ...etiquetas }; delete et[id]; setEtiquetas(et);
    }
  };

  const reiniciarMovimientos = () => {
    const antesM = movsRaw, antesV = vistos, antesB = borrador;
    avisar("Todos los movimientos borrados", () => { setMovsRaw(antesM); setVistos(antesV); setBorrador(antesB); });
    setMovsRaw(movsRaw.filter((m) => m.inversionId)); // las aportaciones se borran con su inversión
    setVistos([]);
    setBorrador(null);
    try { localStorage.removeItem("pendientes"); } catch {}
  };

  // cada inversión nueva genera un gasto de categoría "Inversión", para que el efectivo baje y el total cuadre
  const anadirInversion = (inv) => {
    setInversiones([inv, ...inversiones]);
    const mov = {
      id: "inv-" + inv.id, fecha: inv.fecha, importe: inv.invertido, tipo: "gasto",
      categoria: CAT_INVERSION.n, nota: "Aportación · " + inv.nombre, inversionId: inv.id,
    };
    setMovsRaw(ordenar([mov, ...movs]));
  };
  const borrarInversion = (id) => {
    setInversiones(inversiones.filter((i) => i.id !== id));
    setMovsRaw(movs.filter((m) => m.inversionId !== id));
  };

  const totalIngresos = movs.filter(esIngreso).reduce((s, g) => s + g.importe, 0);
  const totalGastos = movs.filter((g) => !esIngreso(g) && g.categoria !== CAT_INVERSION.n).reduce((s, g) => s + g.importe, 0);
  const totalAportado = movs.filter((g) => g.categoria === CAT_INVERSION.n).reduce((s, g) => s + g.importe, 0);
  const efectivo = efectivoBase + totalIngresos - totalGastos - totalAportado;
  const invValor = inversiones.reduce((s, i) => s + i.valor, 0);
  const patrimonio = efectivo + invValor;

  const pedirPin = (despues) => setPinCb(() => despues);
  const onOjo = () => (visible ? setVisible(false) : pedirPin(() => setVisible(true)));
  const onCartera = () =>
    visible ? setCarteraAbierta(true) : pedirPin(() => { setVisible(true); setCarteraAbierta(true); });

  const onReporte = () =>
    visible ? setReporteAbierto(true) : pedirPin(() => { setVisible(true); setReporteAbierto(true); });

  const ORDEN = ["inicio", "gastos", "inversiones", "anadir", "ajustes"];
  // al cambiar de pestaña, la nueva entra deslizándose desde el lado que toca
  const irTab = (id) => {
    if (id === tab) {
      // tocar la pestaña en la que ya estás: vuelve arriba (y en Ajustes, al menú)
      if (id === "ajustes") setAjSec(null);
      subirArriba();
      return;
    }
    if (id !== "ajustes") setAjSec(null);
    dirRef.current = Math.sign(ORDEN.indexOf(id) - ORDEN.indexOf(tab));
    setTab(id);
  };

  const tabs = [
    { id: "inicio", n: "Inicio", i: I.home },
    { id: "gastos", n: "Gastos", i: I.list },
    { id: "inversiones", n: "Inversiones", i: I.chart },
    { id: "anadir", n: "Añadir", i: I.plus },
    { id: "ajustes", n: "Ajustes", i: I.gear },
  ];

  return (
    <div className="app">
      <Paginas tab={tab} orden={ORDEN} dir={dirRef.current} onCambiar={irTab} atras={tab === "ajustes" && ajSec ? () => setAjSec(null) : null}>
      {tab === "inicio" && (
        <Inicio
          movs={movs} inversiones={inversiones} irA={irTab} abrir={setAbierto} onReporte={onReporte}
          patrimonio={patrimonio} visible={visible} onOjo={onOjo} onCartera={onCartera}
        />
      )}
      {tab === "anadir" && (
        <Anadir
          anadirGastos={anadirGastos} irA={irTab} reglas={reglas} vistos={vistos} movs={movs}
          borrador={borrador} setBorrador={setBorrador} onConfirmar={confirmarImportacion} abrirItem={setItemAbierto}
          perfiles={perfiles} guardarPerfil={(firma, m) => setPerfiles({ ...perfiles, [firma]: m })}
        />
      )}
      {tab === "inversiones" && <Inversiones inversiones={inversiones} setInversiones={setInversiones} onAnadir={anadirInversion} onBorrar={borrarInversion} />}
      {tab === "gastos" && <Gastos movs={movs} abrir={setAbierto} onReset={reiniciarMovimientos} onBorrar={borrarVarios} />}

      {tab === "ajustes" && (
        <Ajustes
          key={ajKey} sec={ajSec} setSec={setAjSec}
          tema={tema} setTema={setTema} etiquetas={etiquetas} setEtiquetas={setEtiquetas}
          catsExtra={catsExtra} setCatsExtra={setCatsExtra} catsBorradas={catsBorradas} setCatsBorradas={setCatsBorradas} onBorrarCat={borrarCategoria} movs={movs}
          datosCopia={{ gastos: movsRaw, inversiones, efectivoBase, reglas, vistos, etiquetas, catsExtra, catsBorradas, perfilesBanco: perfiles, vistosInfo, tema }}
          ultimaCopia={ultimaCopia} setUltimaCopia={setUltimaCopia} pin={pin} setPin={setPin} reglas={reglas} setReglas={setReglas} vistos={vistos} setVistos={setVistos} vistosInfo={vistosInfo} setVistosInfo={setVistosInfo}
        />
      )}
      </Paginas>

      {abierto && (
        <DetalleGasto key={abierto.id} gasto={abierto} onClose={() => setAbierto(null)} onSave={guardarGasto} onDelete={borrarGasto} />
      )}

      {itemAbierto && (
        <DetalleExtracto key={itemAbierto.id} it={itemAbierto} onSave={decidirItem} onQuitar={quitarItem} onClose={() => setItemAbierto(null)} />
      )}

      {pinCb && (
        <PinSheet
          pin={pin}
          onClose={() => setPinCb(null)}
          onOk={() => { const f = pinCb; setPinCb(null); f(); }}
        />
      )}

      {toast && (
        <Aviso key={toast.id} toast={toast}
          onDeshacer={() => { toast.deshacer(); clearTimeout(toastT.current); setToast(null); }}
          onCerrar={() => { clearTimeout(toastT.current); setToast(null); }}
          onPausa={() => clearTimeout(toastT.current)}
          onReanudar={() => { clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(null), 3000); }} />
      )}

      {reporteAbierto && visible && <Reporte movs={movs} onClose={() => setReporteAbierto(false)} />}

      {carteraAbierta && visible && (
        <CarteraSheet
          patrimonio={patrimonio} efectivo={efectivo} invValor={invValor}
          base={efectivoBase} ingresos={totalIngresos} gastos={totalGastos} aportado={totalAportado}
          onSaveBase={(v) => setEfectivoBase(v)} onClose={() => setCarteraAbierta(false)}
        />
      )}

      <div className="tabbar">
        <nav style={{ "--i": Math.max(0, tabs.findIndex((t) => t.id === tab)) }}>
          {tabs.map((t) => (
            <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => { if (t.id === "ajustes" && tab === "ajustes") { setAjKey((k) => k + 1); setAjSec(null); } irTab(t.id); }}>
              {t.i}
              {t.n}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
