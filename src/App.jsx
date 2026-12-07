import { useState, useEffect, useMemo } from "react";

/* ---------- constantes y utilidades ---------- */

const CATS = [
  { n: "Novia", e: "❤️", c: "#ff6b81" },
  { n: "Ocio", e: "🎬", c: "#7c5cff" },
  { n: "Salud", e: "💪", c: "#3ddc97" },
  { n: "Ropa", e: "👕", c: "#ffb347" },
  { n: "Varios", e: "✨", c: "#8d93b8" },
];
const catOf = (n) => CATS.find((c) => c.n === n) || CATS[CATS.length - 1];
const catValida = (n) => (CATS.some((c) => c.n === n) ? n : "Varios");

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
    .sort((a, b) => b.total - a.total);
};

/* ---------- lectura de extractos (de momento DEMO) ---------- */
// En la siguiente fase aquí se llamará a la IA con la imagen.
// Debe devolver: [{ fecha, importe, categoria, nota }]
async function leerExtracto(/* file */) {
  await new Promise((r) => setTimeout(r, 1200));
  const d = hoy();
  return [
    { fecha: d, importe: 42.5, categoria: "Varios", nota: "Mercadona (demo)" },
    { fecha: d, importe: 12.99, categoria: "Ocio", nota: "Netflix (demo)" },
    { fecha: d, importe: 31.2, categoria: "Novia", nota: "Cena (demo)" },
  ];
}

/* ---------- iconos ---------- */
const I = {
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
        <div className="s">{g.categoria}{conFecha && ` · ${fechaCorta(g.fecha)}`}</div>
      </div>
      <div className="amt">−{eur(g.importe)}</div>
    </div>
  );
}

/* ---------- ventana de detalle / edición ---------- */

function DetalleGasto({ gasto, onClose, onSave, onDelete }) {
  const [importe, setImporte] = useState(String(gasto.importe).replace(".", ","));
  const [categoria, setCategoria] = useState(catValida(gasto.categoria));
  const [fecha, setFecha] = useState(gasto.fecha);
  const [nota, setNota] = useState(gasto.nota || "");
  const [confirmar, setConfirmar] = useState(false);
  const c = catOf(categoria);
  const n = parseFloat(String(importe).replace(",", "."));

  function guardar(e) {
    e.preventDefault();
    if (!n || n <= 0 || !fecha) return;
    onSave({ ...gasto, importe: n, categoria, fecha, nota: nota.trim() });
  }

  return (
    <div className="sheet-bg" onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={guardar}>
        <div className="sheet-head">
          <div className="ico" style={{ background: c.c + "26", width: 52, height: 52, fontSize: 26 }}>{c.e}</div>
          <div>
            <h3 style={{ margin: 0 }}>Detalle del gasto</h3>
            <div className="s" style={{ color: "var(--muted)", fontSize: 13, marginTop: 2 }}>{fechaLarga(fecha)}</div>
          </div>
        </div>

        <label className="field"><span>Importe (€)</span>
          <input inputMode="decimal" value={importe} onChange={(e) => setImporte(e.target.value)} />
        </label>
        <div className="field"><span>Categoría</span>
          <div className="chips" style={{ marginBottom: 0 }}>
            {CATS.map((x) => (
              <button type="button" key={x.n} className={"chip " + (categoria === x.n ? "on" : "")} onClick={() => setCategoria(x.n)}>
                {x.e} {x.n}
              </button>
            ))}
          </div>
        </div>
        <label className="field"><span>Fecha</span>
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>
        <label className="field"><span>Nota</span>
          <input placeholder="Sin nota" value={nota} onChange={(e) => setNota(e.target.value)} />
        </label>

        <button className="btn" disabled={!n || n <= 0 || !fecha}>Guardar cambios</button>
        {!confirmar ? (
          <button type="button" className="btn danger" style={{ marginTop: 10 }} onClick={() => setConfirmar(true)}>Eliminar gasto</button>
        ) : (
          <button type="button" className="btn danger" style={{ marginTop: 10 }} onClick={() => onDelete(gasto.id)}>¿Seguro? Pulsa para eliminar</button>
        )}
        <button type="button" className="btn ghost" style={{ marginTop: 10 }} onClick={onClose}>Cancelar</button>
      </form>
    </div>
  );
}

/* ---------- pestaña INICIO ---------- */

function Inicio({ gastos, inversiones, irA, abrir }) {
  const now = new Date();
  const key = now.toISOString().slice(0, 7);
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 7);

  const delMes = gastos.filter((g) => g.fecha.startsWith(key));
  const total = delMes.reduce((s, g) => s + g.importe, 0);
  const totalPrev = gastos.filter((g) => g.fecha.startsWith(prev)).reduce((s, g) => s + g.importe, 0);
  const diff = totalPrev ? ((total - totalPrev) / totalPrev) * 100 : null;
  const porCat = sumPorCategoria(delMes);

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
        <div className="card stat">
          <div className="k">Cartera</div>
          <div className="v">{eur0(valor)}</div>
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
            <Donut datos={porCat} total={total} />
            <div className="legend">
              {porCat.slice(0, 5).map((d) => (
                <div key={d.n}>
                  <span className="dot" style={{ background: catOf(d.n).c }} />
                  <span className="n">
                    {d.n}
                    <small>{((d.total / total) * 100).toFixed(0)}%</small>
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
        {gastos.length === 0 ? (
          <div className="empty">Nada por aquí todavía</div>
        ) : (
          gastos.slice(0, 5).map((g) => <FilaGasto key={g.id} g={g} onOpen={abrir} conFecha />)
        )}
      </div>
      {gastos.length > 5 && (
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={() => irA("gastos")}>Ver todos</button>
      )}
    </div>
  );
}

/* ---------- pestaña AÑADIR ---------- */

function Anadir({ anadirGastos, irA }) {
  const [modo, setModo] = useState("manual");
  const [importe, setImporte] = useState("");
  const [categoria, setCategoria] = useState(CATS[0].n);
  const [fecha, setFecha] = useState(hoy());
  const [nota, setNota] = useState("");
  const [ok, setOk] = useState(false);

  const [archivo, setArchivo] = useState(null);
  const [url, setUrl] = useState(null);
  const [leyendo, setLeyendo] = useState(false);
  const [detectados, setDetectados] = useState(null);

  function guardarManual(e) {
    e.preventDefault();
    const n = parseFloat(String(importe).replace(",", "."));
    if (!n || n <= 0) return;
    anadirGastos([{ fecha, importe: n, categoria, nota: nota.trim() }]);
    setImporte(""); setNota(""); setOk(true);
    setTimeout(() => setOk(false), 1800);
  }

  function elegirArchivo(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    setArchivo(f);
    setUrl(URL.createObjectURL(f));
    setDetectados(null);
  }

  async function analizar() {
    setLeyendo(true);
    try {
      const res = await leerExtracto(archivo);
      setDetectados(res.map((r, i) => ({ ...r, id: i, sel: true })));
    } finally {
      setLeyendo(false);
    }
  }

  const upd = (id, campo, valor) =>
    setDetectados(detectados.map((d) => (d.id === id ? { ...d, [campo]: valor } : d)));

  function confirmar() {
    const elegidos = detectados
      .filter((d) => d.sel)
      .map((d) => ({ fecha: d.fecha, importe: parseFloat(d.importe) || 0, categoria: d.categoria, nota: d.nota }));
    anadirGastos(elegidos);
    setDetectados(null); setArchivo(null); setUrl(null);
    irA("gastos");
  }

  return (
    <div className="screen">
      <h1>Añadir gasto</h1>
      <p className="sub">Manualmente o desde un extracto del banco</p>

      <div className="seg">
        <button className={modo === "manual" ? "on" : ""} onClick={() => setModo("manual")}>✍️ Manual</button>
        <button className={modo === "extracto" ? "on" : ""} onClick={() => setModo("extracto")}>📄 Extracto</button>
      </div>

      {modo === "manual" && (
        <form onSubmit={guardarManual}>
          <div className="card">
            <input
              className="amount-input" inputMode="decimal" placeholder="0,00 €"
              value={importe} onChange={(e) => setImporte(e.target.value)}
            />
            <div className="chips" style={{ marginBottom: 6 }}>
              {CATS.map((c) => (
                <button type="button" key={c.n} className={"chip " + (categoria === c.n ? "on" : "")} onClick={() => setCategoria(c.n)}>
                  {c.e} {c.n}
                </button>
              ))}
            </div>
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
            {ok ? "✓ Guardado" : "Guardar gasto"}
          </button>
        </form>
      )}

      {modo === "extracto" && (
        <>
          {!url && (
            <label className="drop">
              <b>Sube una captura del banco</b>
              Toca para elegir una imagen
              <input type="file" accept="image/*" onChange={elegirArchivo} />
            </label>
          )}
          {url && (
            <>
              <img className="preview" src={url} alt="Extracto" />
              {!detectados && (
                <>
                  <button className="btn" onClick={analizar} disabled={leyendo}>
                    {leyendo ? "Leyendo gastos…" : "🔍 Detectar gastos"}
                  </button>
                  <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => { setUrl(null); setArchivo(null); }}>
                    Cambiar imagen
                  </button>
                </>
              )}
            </>
          )}
          <div className="note">
            ⚠️ Modo demo: de momento la lectura devuelve gastos de ejemplo. En la siguiente fase se conectará la IA para leer tu captura de verdad.
          </div>

          {detectados && (
            <>
              <h2 style={{ marginTop: 8 }}>Gastos detectados</h2>
              <div className="card">
                {detectados.map((d) => (
                  <div className="detected" key={d.id}>
                    <input type="checkbox" checked={d.sel} onChange={(e) => upd(d.id, "sel", e.target.checked)} />
                    <div>
                      <div className="d1">{d.nota || "Sin concepto"}</div>
                      <select value={d.categoria} onChange={(e) => upd(d.id, "categoria", e.target.value)}>
                        {CATS.map((c) => <option key={c.n}>{c.n}</option>)}
                      </select>
                    </div>
                    <input className="imp" inputMode="decimal" value={d.importe} onChange={(e) => upd(d.id, "importe", e.target.value)} />
                  </div>
                ))}
              </div>
              <button className="btn" style={{ marginTop: 14 }} onClick={confirmar} disabled={!detectados.some((d) => d.sel)}>
                Añadir {detectados.filter((d) => d.sel).length} gastos
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- pestaña INVERSIONES ---------- */

function Inversiones({ inversiones, setInversiones }) {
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
    setInversiones([{ id: Date.now(), nombre: nombre.trim(), tipo, invertido: n, valor: n, fecha }, ...inversiones]);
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
              <button className="del" onClick={() => setInversiones(inversiones.filter((x) => x.id !== i.id))}>✕</button>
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

function Gastos({ gastos, abrir }) {
  const now = new Date();
  const [modo, setModo] = useState("mes");
  const [y, setY] = useState(now.getFullYear());
  const [m, setM] = useState(now.getMonth());
  const [filtro, setFiltro] = useState("Todas");

  const prefijo = modo === "mes" ? `${y}-${String(m + 1).padStart(2, "0")}` : `${y}`;
  const periodo = useMemo(() => gastos.filter((g) => g.fecha.startsWith(prefijo)), [gastos, prefijo]);
  const total = periodo.reduce((s, g) => s + g.importe, 0);
  const porCat = sumPorCategoria(periodo);

  const lista = filtro === "Todas" ? periodo : periodo.filter((g) => g.categoria === filtro);

  const mensual = MESES.map((_, i) => {
    const k = `${y}-${String(i + 1).padStart(2, "0")}`;
    return gastos.filter((g) => g.fecha.startsWith(k)).reduce((s, g) => s + g.importe, 0);
  });
  const max = Math.max(...mensual, 1);

  const diasMes = new Date(y, m + 1, 0).getDate();
  const diario = Array.from({ length: diasMes }, (_, i) => {
    const k = `${prefijo}-${String(i + 1).padStart(2, "0")}`;
    return gastos.filter((g) => g.fecha === k).reduce((s, g) => s + g.importe, 0);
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
        <span className="pill">{periodo.length} movimientos{modo === "año" && ` · media ${eur0(total / 12)}/mes`}</span>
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
                <div className="track"><i style={{ width: `${(d.total / total) * 100}%`, background: catOf(d.n).c }} /></div>
              </div>
            ))}
          </div>
        </>
      )}

      <h2>Movimientos</h2>
      <div className="scroll-x">
        {["Todas", ...CATS.map((c) => c.n)].map((c) => (
          <button key={c} className={"chip " + (filtro === c ? "on" : "")} onClick={() => setFiltro(c)}>{c}</button>
        ))}
      </div>

      {fechas.length === 0 && <div className="empty">No hay gastos en este periodo</div>}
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

/* ---------- App ---------- */

export default function App() {
  const [tab, setTab] = useState("inicio");
  const [gastosRaw, setGastos] = useLocal("gastos", []);
  const [inversiones, setInversiones] = useLocal("inversiones", []);
  const [abierto, setAbierto] = useState(null);

  // categorías antiguas que ya no existen pasan a "Varios"
  const gastos = useMemo(() => gastosRaw.map((g) => ({ ...g, categoria: catValida(g.categoria) })), [gastosRaw]);
  const ordenar = (l) => [...l].sort((a, b) => b.fecha.localeCompare(a.fecha));

  const anadirGastos = (nuevos) => {
    const conId = nuevos.map((g, i) => ({ ...g, id: Date.now() + i }));
    setGastos(ordenar([...conId, ...gastos]));
  };
  const guardarGasto = (g) => {
    setGastos(ordenar(gastos.map((x) => (x.id === g.id ? g : x))));
    setAbierto(null);
  };
  const borrarGasto = (id) => {
    setGastos(gastos.filter((g) => g.id !== id));
    setAbierto(null);
  };

  const tabs = [
    { id: "inicio", n: "Inicio", i: I.home },
    { id: "gastos", n: "Gastos", i: I.list },
    { id: "inversiones", n: "Inversiones", i: I.chart },
    { id: "anadir", n: "Añadir", i: I.plus },
  ];

  return (
    <div className="app">
      {tab === "inicio" && <Inicio gastos={gastos} inversiones={inversiones} irA={setTab} abrir={setAbierto} />}
      {tab === "anadir" && <Anadir anadirGastos={anadirGastos} irA={setTab} />}
      {tab === "inversiones" && <Inversiones inversiones={inversiones} setInversiones={setInversiones} />}
      {tab === "gastos" && <Gastos gastos={gastos} abrir={setAbierto} />}

      {abierto && (
        <DetalleGasto gasto={abierto} onClose={() => setAbierto(null)} onSave={guardarGasto} onDelete={borrarGasto} />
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
