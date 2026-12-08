import { useState, useEffect, useMemo } from "react";
import { procesarCSV, tipoLegible } from "./extracto.js";

/* ---------- constantes y utilidades ---------- */

const CATS = [
  { n: "Novia", e: "❤️", c: "#ff6b81" },
  { n: "Ocio", e: "🎬", c: "#7c5cff" },
  { n: "Salud", e: "💪", c: "#3ddc97" },
  { n: "Ropa", e: "👕", c: "#ffb347" },
  { n: "Varios", e: "✨", c: "#8d93b8" },
];
const INGRESO_CATS = [
  { n: "Nómina", e: "💼", c: "#3ddc97" },
  { n: "Bizum", e: "🤝", c: "#f06bd9" },
  { n: "Otros ingresos", e: "💰", c: "#38d6c4" },
];
const CAT_INVERSION = { n: "Inversión", e: "📈", c: "#4b9bff" };
const catOf = (n) => [...CATS, CAT_INVERSION, ...INGRESO_CATS].find((c) => c.n === n) || CATS[CATS.length - 1];
const catValida = (n, tipo) => {
  if (tipo !== "ingreso" && n === CAT_INVERSION.n) return n;
  const l = tipo === "ingreso" ? INGRESO_CATS : CATS;
  return l.some((c) => c.n === n) ? n : l[l.length - 1].n;
};
const esIngreso = (m) => m.tipo === "ingreso";

// Para los totales de gasto: los Bizum restan de la categoría que compensan
// y las aportaciones a inversión no cuentan como gasto.
const paraAnalitica = (movs) =>
  movs.flatMap((m) => {
    if (esIngreso(m)) {
      return m.categoria === "Bizum" ? [{ ...m, tipo: "gasto", importe: -m.importe, categoria: m.compensa || "Ocio" }] : [];
    }
    return m.categoria === CAT_INVERSION.n ? [] : [m];
  });
const PIN = "0000";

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
      <circle cx="50" cy="50" r={r} fill="none" stroke="#232846" strokeWidth="14" />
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
      <text x="50" y="48" textAnchor="middle" fill="#8d93b8" fontSize="7">Total</text>
      <text x="50" y="59" textAnchor="middle" fill="#f2f4ff" fontSize="10" fontWeight="700">{eur0(total)}</text>
    </svg>
  );
}

function FilaGasto({ g, onOpen, conFecha }) {
  const c = catOf(g.categoria);
  return (
    <div className="row click" role="button" onClick={() => onOpen && onOpen(g)}>
      <div className="ico" style={{ background: c.c + "26" }}>{c.e}</div>
      <div className="mid">
        <div className="t">{g.nota || g.categoria}</div>
        <div className="s">{g.categoria === "Bizum" && g.compensa ? `Bizum · compensa ${g.compensa}` : g.categoria}{conFecha && ` · ${fechaCorta(g.fecha)}`}</div>
      </div>
      <div className={"amt " + (esIngreso(g) ? "pos" : "")}>{esIngreso(g) ? "+" : "−"}{eur(g.importe)}</div>
    </div>
  );
}

/* ---------- ventana de detalle / edición ---------- */

function DetalleGasto({ gasto, onClose, onSave, onDelete }) {
  const [importe, setImporte] = useState(String(gasto.importe).replace(".", ","));
  const lista = esIngreso(gasto) ? INGRESO_CATS : gasto.categoria === CAT_INVERSION.n ? [CAT_INVERSION] : CATS;
  const [compensa, setCompensa] = useState(gasto.compensa || "Ocio");
  const [categoria, setCategoria] = useState(catValida(gasto.categoria, gasto.tipo));
  const [fecha, setFecha] = useState(gasto.fecha);
  const [nota, setNota] = useState(gasto.nota || "");
  const [confirmar, setConfirmar] = useState(false);
  const c = catOf(categoria);
  const n = parseFloat(String(importe).replace(",", "."));

  function guardar(e) {
    e.preventDefault();
    if (!n || n <= 0 || !fecha) return;
    onSave({ ...gasto, importe: n, categoria, fecha, nota: nota.trim(), compensa: esIngreso(gasto) && categoria === "Bizum" ? compensa : undefined });
  }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={guardar}>
        <div className="sheet-head">
          <div className="ico" style={{ background: c.c + "26", width: 52, height: 52, fontSize: 26 }}>{c.e}</div>
          <div>
            <h3 style={{ margin: 0 }}>{esIngreso(gasto) ? "Detalle del ingreso" : "Detalle del gasto"}</h3>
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
                {x.e} {x.n}
              </button>
            ))}
          </div>
        </div>
        {esIngreso(gasto) && categoria === "Bizum" && (
          <div className="field"><span>¿Qué gasto compensa?</span>
            <div className="chips" style={{ marginBottom: 0 }}>
              {CATS.map((x) => (
                <button type="button" key={x.n} className={"chip " + (compensa === x.n ? "on" : "")} onClick={() => setCompensa(x.n)}>
                  {x.e} {x.n}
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

function Inicio({ movs, inversiones, irA, abrir, patrimonio, visible, onOjo, onCartera, pendientesN, onRevisar }) {
  const gastos = paraAnalitica(movs);
  const now = new Date();
  const key = now.toISOString().slice(0, 7);
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 7);

  const delMes = gastos.filter((g) => g.fecha.startsWith(key));
  const total = delMes.reduce((s, g) => s + g.importe, 0);
  const totalPrev = gastos.filter((g) => g.fecha.startsWith(prev)).reduce((s, g) => s + g.importe, 0);
  const diff = totalPrev ? ((total - totalPrev) / totalPrev) * 100 : null;
  const porCat = sumPorCategoria(delMes);
  const totalCat = porCat.reduce((s, d) => s + d.total, 0);

  const invertido = inversiones.reduce((s, i) => s + i.invertido, 0);
  const valor = inversiones.reduce((s, i) => s + i.valor, 0);
  const rent = invertido ? ((valor - invertido) / invertido) * 100 : 0;

  return (
    <div className="screen">
      <h1>Bienvenido de vuelta jefe 👋</h1>
      <p className="sub">Tu situación a un vistazo</p>

      <div className="hero">
        <div className="label">Gastado en {nombreMes(now.getFullYear(), now.getMonth())}</div>
        <div className="big">{eur(total)}</div>
        {diff !== null ? (
          <span className="pill">{diff >= 0 ? "▲" : "▼"} {Math.abs(diff).toFixed(0)}% vs. mes anterior</span>
        ) : (
          <span className="pill">Sin datos del mes anterior</span>
        )}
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

      {pendientesN > 0 && (
        <button className="aviso" onClick={onRevisar}>
          🔔 {pendientesN} {pendientesN === 1 ? "movimiento por revisar" : "movimientos por revisar"} <span>›</span>
        </button>
      )}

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
                    {d.n}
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

function Anadir({ anadirGastos, irA, reglas, vistos, onImportar, pendientesN, onRevisar, borrador, setBorrador, abrirBorrador }) {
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
  const [nota, setNota] = useState("");
  const [ok, setOk] = useState(false);

  function guardarManual(e) {
    e.preventDefault();
    const n = parseFloat(String(importe).replace(",", "."));
    if (!n || n <= 0) return;
    anadirGastos([{ fecha, importe: n, categoria, nota: nota.trim(), tipo, ...(tipo === "ingreso" && categoria === "Bizum" ? { compensa } : {}) }]);
    setImporte(""); setNota(""); setOk(true);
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
                  {c.e} {c.n}
                </button>
              ))}
            </div>
            {tipo === "ingreso" && categoria === "Bizum" && (
              <div className="field" style={{ marginTop: 10 }}>
                <span>¿Qué gasto compensa?</span>
                <div className="chips" style={{ marginBottom: 0 }}>
                  {CATS.map((c) => (
                    <button type="button" key={c.n} className={"chip " + (compensa === c.n ? "on" : "")} onClick={() => setCompensa(c.n)}>
                      {c.e} {c.n}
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
          reglas={reglas} vistos={vistos} onImportar={onImportar}
          pendientesN={pendientesN} onRevisar={onRevisar} irA={irA}
          borrador={borrador} setBorrador={setBorrador} abrirBorrador={abrirBorrador}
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

function Gastos({ movs, abrir }) {
  const gastos = paraAnalitica(movs);
  const now = new Date();
  const [modo, setModo] = useState("mes");
  const [y, setY] = useState(now.getFullYear());
  const [m, setM] = useState(now.getMonth());
  const [filtro, setFiltro] = useState("Todas");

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

      <div className="hero">
        <div className="label">Total {modo === "mes" ? "del mes" : "del año"}</div>
        <div className="big">{eur(total)}</div>
        <span className="pill">{nGastos} gastos{modo === "año" && ` · media ${eur0(total / 12)}/mes`}{ingresosPeriodo > 0 && ` · +${eur0(ingresosPeriodo)} ingresos`}{invertidoPeriodo > 0 && ` · ${eur0(invertidoPeriodo)} invertidos`}</span>
      </div>

      {modo === "mes" ? (
        <>
          <h2>Evolución diaria</h2>
          <div className="card">
            <div className="bars dias">
              {diario.map((v, i) => {
                const d = i + 1;
                const esHoy = `${prefijo}-${String(d).padStart(2, "0")}` === hoyKey;
                return (
                  <div key={d} className={"bar " + (esHoy ? "cur" : "")}>
                    <i style={{ height: `${(v / maxDia) * 100}%` }} />
                    <small style={{ visibility: d === 1 || d % 5 === 0 ? "visible" : "hidden" }}>{d}</small>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <>
          <h2>Evolución {y}</h2>
          <div className="card">
            <div className="bars">
              {mensual.map((v, i) => (
                <div key={i} className="bar">
                  <i style={{ height: `${(v / max) * 100}%` }} />
                  <small>{MESES[i][0].toUpperCase()}</small>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {porCat.length > 0 && (
        <>
          <h2>Por categoría</h2>
          <div className="card">
            {porCat.map((d) => (
              <div className="cat-bar" key={d.n}>
                <div className="h"><span>{catOf(d.n).e} {d.n}</span><b>{eur(d.total)}</b></div>
                <div className="track"><i style={{ width: `${(d.total / totalCat) * 100}%`, background: catOf(d.n).c }} /></div>
              </div>
            ))}
          </div>
        </>
      )}

      <h2>Movimientos</h2>
      <div className="scroll-x">
        {["Todas", ...CATS.map((c) => c.n), CAT_INVERSION.n, "Ingresos"].map((c) => (
          <button key={c} className={"chip " + (filtro === c ? "on" : "")} onClick={() => setFiltro(c)}>{c}</button>
        ))}
      </div>

      {fechas.length === 0 && <div className="empty">No hay movimientos en este periodo</div>}
      {fechas.map((f) => (
        <div key={f}>
          <div className="dia">{fechaLarga(f)}</div>
          <div className="card" style={{ padding: "4px 16px" }}>
            {grupos[f].map((g) => <FilaGasto key={g.id} g={g} onOpen={abrir} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- importar extracto ---------- */

function ImportarExtracto({ reglas, vistos, onImportar, pendientesN, onRevisar, irA, borrador, setBorrador, abrirBorrador }) {
  const res = borrador; // el borrador se guarda: si cambias de pestaña, no pierdes el progreso
  const setRes = setBorrador;
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState(null);

  async function elegir(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setError(""); setHecho(null);
    try {
      const r = procesarCSV(await f.text(), reglas, new Set(vistos));
      if (r.filas === 0) throw new Error("No he encontrado movimientos en el archivo.");
      setRes(r);
    } catch (err) {
      setRes(null);
      setError(err.message || "No he podido leer el archivo.");
    }
  }

  function confirmar() {
    onImportar(res);
    setHecho({ n: res.auto.length, dudas: res.dudas.length });
    setRes(null);
  }

  const ign = res ? res.ignorados.inversion + res.ignorados.saveback + res.ignorados.regla : 0;

  return (
    <>
      {!res && (
        <label className="drop">
          <b>Sube el extracto de tu banco</b>
          Archivo CSV de movimientos
          <input type="file" accept=".csv,text/csv" onChange={elegir} />
        </label>
      )}

      {error && <div className="note" style={{ color: "var(--bad)" }}>{error}</div>}

      {hecho && (
        <div className="card" style={{ marginTop: 12 }}>
          <b>✓ Importados {hecho.n} movimientos</b>
          <p className="sub" style={{ margin: "6px 0 12px" }}>
            {hecho.dudas > 0 ? `${hecho.dudas} están pendientes de revisar.` : "No ha quedado ninguna duda."}
          </p>
          {hecho.dudas > 0 && <button className="btn" onClick={onRevisar}>Revisar {hecho.dudas} dudas</button>}
          <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => irA("gastos")}>Ver en Gastos</button>
        </div>
      )}

      {!res && !hecho && pendientesN > 0 && (
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={onRevisar}>🔔 Revisar {pendientesN} dudas pendientes</button>
      )}

      {res && (
        <>
          <div className="grid2" style={{ marginTop: 0 }}>
            <div className="card stat"><div className="k">Se añadirán</div><div className="v">{res.auto.length}</div></div>
            <div className="card stat"><div className="k">Por revisar</div><div className="v">{res.dudas.length}</div></div>
            <div className="card stat"><div className="k">Duplicados</div><div className="v">{res.duplicados}</div></div>
            <div className="card stat"><div className="k">Ignorados</div><div className="v">{ign}</div></div>
          </div>
          <div className="note">
            Se ignoran las operaciones de inversión y el saveback (las aportaciones las apuntas tú en Inversiones y se restan del efectivo). Toca un movimiento para modificarlo. Los duplicados se detectan por el identificador del banco.
          </div>

          {res.auto.length > 0 && (
            <>
              <h2 style={{ marginTop: 8 }}>Se añadirán</h2>
              <div className="card" style={{ padding: "4px 16px" }}>
                {res.auto.map((m) => <FilaGasto key={m.id} g={m} conFecha onOpen={abrirBorrador} />)}
              </div>
            </>
          )}

          <button className="btn" style={{ marginTop: 16 }} onClick={confirmar} disabled={res.auto.length + res.dudas.length === 0}>
            Importar {res.auto.length} movimientos{res.dudas.length > 0 ? ` y guardar ${res.dudas.length} dudas` : ""}
          </button>
          <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => setRes(null)}>Cancelar</button>
        </>
      )}
    </>
  );
}

/* ---------- bandeja "por revisar" ---------- */

function RevisarSheet({ sesion, pendientes, onResolver, onClose }) {
  const [idx, setIdx] = useState(0);
  const [recordar, setRecordar] = useState(true);
  const [avanzar, setAvanzar] = useState(false);

  const N = sesion.length;
  const resuelta = (x) => !pendientes.some((p) => p.id === x.id);
  const quedan = sesion.filter((x) => !resuelta(x)).length;

  // tras resolver una duda, pasa a la siguiente que siga sin resolver
  useEffect(() => {
    if (!avanzar) return;
    setAvanzar(false);
    for (let k = 1; k <= N; k++) {
      const j = (idx + k) % N;
      if (!resuelta(sesion[j])) { setIdx(j); return; }
    }
  }, [pendientes]); // eslint-disable-line

  if (quedan === 0) {
    return (
      <div className="sheet-bg" onClick={onClose}>
        <div className="sheet" onClick={(e) => e.stopPropagation()}>
          <h3>🎉 Todo revisado</h3>
          <p className="sub">No queda ningún movimiento pendiente.</p>
          <button className="btn" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    );
  }

  const it = sesion[idx];
  const hecha = resuelta(it);
  const esGasto = it.importe < 0;
  const lista = esGasto ? CATS : INGRESO_CATS;
  const elegir = (decision) => { onResolver(it, decision, recordar); setAvanzar(true); };

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="rev-nav">
          <button type="button" onClick={() => setIdx((idx - 1 + N) % N)} disabled={N < 2} aria-label="Anterior">‹</button>
          <div>
            <b>{idx + 1}/{N}</b>
            <small>{quedan === 1 ? "1 sin resolver" : `${quedan} sin resolver`}</small>
          </div>
          <button type="button" onClick={() => setIdx((idx + 1) % N)} disabled={N < 2} aria-label="Siguiente">›</button>
        </div>

        <h3 style={{ margin: "14px 0 2px" }}>{it.nombre}</h3>
        <div className="s" style={{ color: "var(--muted)", fontSize: 13 }}>
          {tipoLegible(it.tipoCsv)} · {fechaLarga(it.fecha)}
        </div>
        <div className={"big-num " + (esGasto ? "" : "pos")}>{esGasto ? "−" : "+"}{eur(Math.abs(it.importe))}</div>

        {hecha ? (
          <div className="note" style={{ color: "var(--good)" }}>
            ✓ Ya resuelta. Si quieres cambiarla, edítala desde la pestaña Gastos.
          </div>
        ) : (
          <>
            <div className="field"><span>{esGasto ? "¿En qué categoría lo pongo?" : "¿Qué tipo de ingreso es?"}</span>
              <div className="chips" style={{ marginBottom: 0 }}>
                {lista.map((c) => (
                  <button type="button" key={c.n} className="chip" onClick={() => elegir({ accion: "categoria", categoria: c.n })}>
                    {c.e} {c.n}
                  </button>
                ))}
                <button type="button" className="chip" onClick={() => elegir({ accion: "ignorar" })}>🚫 Ignorar</button>
              </div>
            </div>
            <p className="sub" style={{ fontSize: 12.5, margin: "0 0 12px" }}>
              “Ignorar” no cuenta ni como gasto ni como ingreso (por ejemplo, un traspaso entre tus propias cuentas).
            </p>
            <label className="check">
              <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />
              <span>Recordar para “{it.nombre}”</span>
            </label>
          </>
        )}

        <button type="button" className="btn ghost" style={{ marginTop: 14 }} onClick={onClose}>Seguir luego</button>
      </div>
    </div>
  );
}

/* ---------- código de privacidad y ventana de cartera ---------- */

function PinSheet({ onOk, onClose }) {
  const [d, setD] = useState("");
  const [err, setErr] = useState(false);

  function tecla(k) {
    if (err) return;
    if (k === "←") return setD(d.slice(0, -1));
    if (d.length >= 4) return;
    const n = d + k;
    setD(n);
    if (n.length === 4) {
      if (n === PIN) onOk();
      else {
        setErr(true);
        setTimeout(() => { setErr(false); setD(""); }, 550);
      }
    }
  }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ textAlign: "center", marginBottom: 4 }}>Introduce el código</h3>
        <p className="sub" style={{ textAlign: "center" }}>Para ver tu dinero</p>
        <div className={"pin-dots " + (err ? "err" : "")}>
          {[0, 1, 2, 3].map((i) => <i key={i} className={i < d.length ? "on" : ""} />)}
        </div>
        <div className="keypad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "←"].map((k, i) =>
            k === "" ? <span key={i} /> : <button key={i} type="button" onClick={() => tecla(k)}>{k}</button>
          )}
        </div>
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
  const [tab, setTab] = useState("inicio");
  const [movsRaw, setMovsRaw] = useLocal("gastos", []);
  const [inversiones, setInversiones] = useLocal("inversiones", []);
  const [efectivoBase, setEfectivoBase] = useLocal("efectivoBase", 0);
  const [pendientes, setPendientes] = useLocal("pendientes", []);
  const [reglas, setReglas] = useLocal("reglas", {});
  const [vistos, setVistos] = useLocal("vistos", []);
  const [revisando, setRevisando] = useState(false);
  const [sesion, setSesion] = useState([]);
  const [borrador, setBorrador] = useLocal("borrador", null);
  const [abierto, setAbierto] = useState(null);

  const [visible, setVisible] = useState(false);
  const [pinCb, setPinCb] = useState(null);
  const [carteraAbierta, setCarteraAbierta] = useState(false);

  // el dinero vuelve a ocultarse al salir de la app
  useEffect(() => {
    const f = () => { if (document.hidden) { setVisible(false); setCarteraAbierta(false); } };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);

  // categorías antiguas o inexistentes pasan a la última de su tipo
  const movs = useMemo(
    () => movsRaw.map((g) => {
      const tipo = g.tipo === "ingreso" ? "ingreso" : "gasto";
      return { ...g, tipo, categoria: catValida(g.categoria, tipo) };
    }),
    [movsRaw]
  );
  const ordenar = (l) => [...l].sort((a, b) => b.fecha.localeCompare(a.fecha));

  const anadirGastos = (nuevos) => {
    const conId = nuevos.map((g, i) => ({ ...g, id: Date.now() + i }));
    setMovsRaw(ordenar([...conId, ...movs]));
  };
  // si corriges la categoría de un movimiento importado, la app recuerda ese comercio
  const aprender = (g, antes) => {
    if (g.comercio && antes && antes.categoria !== g.categoria) {
      setReglas({ ...reglas, [g.comercio]: { accion: "categoria", categoria: g.categoria, tipo: g.tipo } });
    }
  };
  const guardarGasto = (g) => {
    if (abierto?.origen === "borrador") {
      aprender(g, abierto.g);
      setBorrador({ ...borrador, auto: borrador.auto.map((x) => (x.id === g.id ? g : x)) });
    } else {
      aprender(g, movs.find((x) => x.id === g.id));
      if (g.inversionId) {
        setInversiones(inversiones.map((i) => (i.id === g.inversionId ? { ...i, invertido: g.importe, fecha: g.fecha } : i)));
      }
      setMovsRaw(ordenar(movs.map((x) => (x.id === g.id ? g : x))));
    }
    setAbierto(null);
  };
  const borrarGasto = (id) => {
    if (abierto?.origen === "borrador") setBorrador({ ...borrador, auto: borrador.auto.filter((x) => x.id !== id) });
    else setMovsRaw(movs.filter((g) => g.id !== id));
    setAbierto(null);
  };
  const abrirMov = (g) => setAbierto({ g, origen: "mov" });
  const abrirBorrador = (g) => setAbierto({ g, origen: "borrador" });
  const abrirRevision = () => { setSesion(pendientes); setRevisando(true); };

  const importar = (r) => {
    setMovsRaw(ordenar([...r.auto, ...movs]));
    setPendientes([...pendientes, ...r.dudas]);
    setVistos([...vistos, ...r.ids]);
  };

  const resolver = (it, decision, recordar) => {
    // con "recordar", se resuelven a la vez todos los pendientes del mismo comercio o persona
    const mismos = recordar
      ? pendientes.filter((p) => p.clave === it.clave && (decision.accion === "ignorar" || p.importe < 0 === it.importe < 0))
      : [it];
    setPendientes(pendientes.filter((p) => !mismos.some((m) => m.id === p.id)));
    if (decision.accion === "categoria") {
      const nuevos = mismos.map((m) => ({
        id: "tr-" + m.id, fecha: m.fecha, importe: Math.abs(m.importe), tipo: m.importe < 0 ? "gasto" : "ingreso",
        categoria: decision.categoria, nota: m.nombre, comercio: m.clave,
        ...(decision.categoria === "Bizum" ? { compensa: "Ocio" } : {}),
      }));
      setMovsRaw(ordenar([...nuevos, ...movs]));
      if (recordar) setReglas({ ...reglas, [it.clave]: { accion: "categoria", categoria: decision.categoria, tipo: it.importe < 0 ? "gasto" : "ingreso" } });
    } else if (recordar) {
      setReglas({ ...reglas, [it.clave]: { accion: "ignorar" } });
    }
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

  const tabs = [
    { id: "inicio", n: "Inicio", i: I.home },
    { id: "gastos", n: "Gastos", i: I.list },
    { id: "inversiones", n: "Inversiones", i: I.chart },
    { id: "anadir", n: "Añadir", i: I.plus },
  ];

  return (
    <div className="app">
      {tab === "inicio" && (
        <Inicio
          movs={movs} inversiones={inversiones} irA={setTab} abrir={abrirMov}
          patrimonio={patrimonio} visible={visible} onOjo={onOjo} onCartera={onCartera}
          pendientesN={pendientes.length} onRevisar={abrirRevision}
        />
      )}
      {tab === "anadir" && (
        <Anadir
          anadirGastos={anadirGastos} irA={setTab} reglas={reglas} vistos={vistos}
          onImportar={importar} pendientesN={pendientes.length} onRevisar={abrirRevision}
          borrador={borrador} setBorrador={setBorrador} abrirBorrador={abrirBorrador}
        />
      )}
      {tab === "inversiones" && <Inversiones inversiones={inversiones} setInversiones={setInversiones} onAnadir={anadirInversion} onBorrar={borrarInversion} />}
      {tab === "gastos" && <Gastos movs={movs} abrir={abrirMov} />}

      {abierto && (
        <DetalleGasto key={abierto.g.id} gasto={abierto.g} onClose={() => setAbierto(null)} onSave={guardarGasto} onDelete={borrarGasto} />
      )}

      {revisando && <RevisarSheet sesion={sesion} pendientes={pendientes} onResolver={resolver} onClose={() => setRevisando(false)} />}

      {pinCb && (
        <PinSheet
          onClose={() => setPinCb(null)}
          onOk={() => { const f = pinCb; setPinCb(null); f(); }}
        />
      )}

      {carteraAbierta && visible && (
        <CarteraSheet
          patrimonio={patrimonio} efectivo={efectivo} invValor={invValor}
          base={efectivoBase} ingresos={totalIngresos} gastos={totalGastos} aportado={totalAportado}
          onSaveBase={(v) => setEfectivoBase(v)} onClose={() => setCarteraAbierta(false)}
        />
      )}

      <div className="tabbar">
        <nav>
          {tabs.map((t) => (
            <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
              {t.i}
              {t.n}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
