import { useEffect, useMemo, useState } from "react";
import {
  collection, onSnapshot, addDoc, doc, getDoc,
  runTransaction, serverTimestamp,
} from "firebase/firestore";
import { db } from "./firebase";
import "./App.css";

/* ---------- Constantes y utilidades ---------- */
const DEPTOS = ["Blikon", "Nter", "Observatorio", "Pi:Pi", "Finanzas"];
const COLOR = {
  Blikon: "#e6b86a", Nter: "#8fb8e8", Observatorio: "#c9a0e0",
  "Pi:Pi": "#e88fa5", Finanzas: "#a6d58f",
};
const CAMPOS = [
  ["marca", "Marca", "Dell"],
  ["modelo", "Modelo", "Latitude 5440"],
  ["idEquipo", "ID del equipo", "EQ-0001"],
  ["procesador", "Procesador", "Intel Core i5-1335U"],
  ["ram", "Cantidad de RAM", "16 GB"],
  ["almacenamiento", "Almacenamiento", "512 GB SSD"],
];
const MAX_PDF = 700 * 1024; // Firestore permite ~1 MB por documento (el PDF se guarda en base64)

const norm = (s) =>
  (s || "").toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const hoy = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const fmtFecha = (f) =>
  f ? new Date(f + "T00:00:00").toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "—";
const toBase64 = (file) =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });

/* ---------- Piezas reutilizables ---------- */
function Modal({ title, onClose, wide, children }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"modal" + (wide ? " wide" : "")} role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="x" onClick={onClose} aria-label="Cerrar">×</button>
        </header>
        {children}
      </div>
    </div>
  );
}

const Depto = ({ d }) => (
  <span className="depto"><i style={{ background: COLOR[d] || "#888" }} />{d}</span>
);

const Specs = ({ e }) => (
  <dl className="specs">
    <dt>ID</dt><dd className="id">{e.idEquipo}</dd>
    <dt>Procesador</dt><dd>{e.procesador}</dd>
    <dt>RAM</dt><dd>{e.ram}</dd>
    <dt>Disco</dt><dd>{e.almacenamiento}</dd>
  </dl>
);

/* ---------- Modal: ingresar equipo nuevo a stock ---------- */
function NuevoEquipo({ existentes, onClose }) {
  const [f, setF] = useState(Object.fromEntries(CAMPOS.map(([k]) => [k, ""])));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function guardar(e) {
    e.preventDefault();
    const datos = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()]));
    if (existentes.some((x) => norm(x.idEquipo) === norm(datos.idEquipo)))
      return setErr("Ya existe un equipo con ese ID.");
    setBusy(true);
    try {
      await addDoc(collection(db, "equipos"), { ...datos, estado: "stock", creado: serverTimestamp() });
      onClose();
    } catch {
      setErr("No se pudo guardar. Revisa tu conexión y las reglas de Firestore.");
      setBusy(false);
    }
  }

  return (
    <Modal title="Ingresar equipo a stock" onClose={onClose}>
      <form onSubmit={guardar}>
        <div className="grid2">
          {CAMPOS.map(([k, label, ph]) => (
            <label key={k}>{label}
              <input required placeholder={ph} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            </label>
          ))}
        </div>
        {err && <p className="error">{err}</p>}
        <footer>
          <button type="button" className="ghost" onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={busy}>{busy ? "Guardando…" : "Guardar en stock"}</button>
        </footer>
      </form>
    </Modal>
  );
}

/* ---------- Modal: asignar equipo ---------- */
function Asignar({ eq, onClose }) {
  const [f, setF] = useState({ nombre: "", depto: "", fecha: hoy(), entrega: "" });
  const [file, setFile] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  function elegir(e) {
    const p = e.target.files[0];
    setErr("");
    if (!p) return setFile(null);
    if (p.type !== "application/pdf") { e.target.value = ""; return setErr("El comodato debe ser un archivo PDF."); }
    if (p.size > MAX_PDF) { e.target.value = ""; return setErr("El PDF pesa más de 700 KB. Comprímelo e inténtalo de nuevo."); }
    setFile(p);
  }

  async function guardar(e) {
    e.preventDefault();
    if (!file) return setErr("Carga el PDF del comodato.");
    setBusy(true);
    try {
      const base64 = await toBase64(file);
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "equipos", eq.id);
        const snap = await tx.get(ref);
        if (!snap.exists() || snap.data().estado !== "stock") throw new Error("ocupado");
        tx.update(ref, {
          estado: "entregado", asignadoA: f.nombre.trim(), departamento: f.depto,
          fechaAsignacion: f.fecha, entregadoPor: f.entrega.trim(), comodatoNombre: file.name,
        });
        tx.set(doc(db, "comodatos", eq.id), { nombre: file.name, base64 });
      });
      onClose();
    } catch (x) {
      setErr(x.message === "ocupado" ? "Este equipo ya no está en stock." : "No se pudo asignar. Intenta de nuevo.");
      setBusy(false);
    }
  }

  return (
    <Modal title="Asignar equipo" onClose={onClose}>
      <p className="resumen">{eq.marca} {eq.modelo} <span className="id">{eq.idEquipo}</span></p>
      <form onSubmit={guardar}>
        <label>Nombre de la persona
          <input required value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
        </label>
        <div className="grid2">
          <label>Departamento
            <select required value={f.depto} onChange={(e) => setF({ ...f, depto: e.target.value })}>
              <option value="" disabled>Elige uno</option>
              {DEPTOS.map((d) => <option key={d}>{d}</option>)}
            </select>
          </label>
          <label>Fecha de asignación
            <input type="date" required value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} />
          </label>
        </div>
        <label>Nombre de quien entrega el equipo
          <input required value={f.entrega} onChange={(e) => setF({ ...f, entrega: e.target.value })} />
        </label>
        <label>Comodato (PDF, máx. 700 KB)
          <input type="file" accept="application/pdf" onChange={elegir} />
        </label>
        {err && <p className="error">{err}</p>}
        <footer>
          <button type="button" className="ghost" onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={busy}>{busy ? "Asignando…" : "Asignar equipo"}</button>
        </footer>
      </form>
    </Modal>
  );
}

/* ---------- Modal: ver comodato (PDF) ---------- */
function Comodato({ eq, onClose }) {
  const [url, setUrl] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let u;
    (async () => {
      try {
        const s = await getDoc(doc(db, "comodatos", eq.id));
        if (!s.exists()) return setErr("Este equipo no tiene comodato cargado.");
        const bytes = Uint8Array.from(atob(s.data().base64), (c) => c.charCodeAt(0));
        u = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        setUrl(u);
      } catch {
        setErr("No se pudo cargar el PDF.");
      }
    })();
    return () => u && URL.revokeObjectURL(u);
  }, [eq.id]);

  return (
    <Modal title={`Comodato de ${eq.asignadoA}`} onClose={onClose} wide>
      {err ? <p className="error">{err}</p> : url ? <iframe className="pdf" src={url} title="Comodato" /> : <p className="vacio">Abriendo documento…</p>}
    </Modal>
  );
}

/* ---------- Pestaña: entregados ---------- */
function Entregados({ lista, onComodato }) {
  const [q, setQ] = useState("");
  const [marca, setMarca] = useState("");
  const [depto, setDepto] = useState("");
  const marcas = [...new Set(lista.map((e) => e.marca))].sort();

  const vista = lista.filter((e) => {
    const hay = norm(`${e.asignadoA} ${e.marca} ${e.departamento}`);
    return (
      (!marca || e.marca === marca) &&
      (!depto || e.departamento === depto) &&
      norm(q).split(/\s+/).filter(Boolean).every((t) => hay.includes(t))
    );
  });

  return (
    <section>
      <div className="tools">
        <input className="buscar" type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre, apellido, marca o departamento" aria-label="Buscar" />
        <select value={marca} onChange={(e) => setMarca(e.target.value)} aria-label="Filtrar por marca">
          <option value="">Todas las marcas</option>
          {marcas.map((m) => <option key={m}>{m}</option>)}
        </select>
        <select value={depto} onChange={(e) => setDepto(e.target.value)} aria-label="Filtrar por departamento">
          <option value="">Todos los departamentos</option>
          {DEPTOS.map((d) => <option key={d}>{d}</option>)}
        </select>
      </div>
      {vista.length === 0 ? (
        <p className="vacio">{lista.length ? "Ningún equipo coincide con la búsqueda." : "Aún no hay equipos entregados. Asigna uno desde la pestaña En stock."}</p>
      ) : (
        <table>
          <thead>
            <tr><th>Nombre completo</th><th>Departamento</th><th>Equipo</th><th>Entregado el</th><th>Lo entregó</th><th></th></tr>
          </thead>
          <tbody>
            {vista.map((e) => (
              <tr key={e.id}>
                <td data-label="Nombre" className="nombre">{e.asignadoA}</td>
                <td data-label="Departamento"><Depto d={e.departamento} /></td>
                <td data-label="Equipo"><strong>{e.marca} {e.modelo}</strong><Specs e={e} /></td>
                <td data-label="Entregado el">{fmtFecha(e.fechaAsignacion)}</td>
                <td data-label="Lo entregó">{e.entregadoPor}</td>
                <td><button className="ghost" onClick={() => onComodato(e)}>Ver comodato</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/* ---------- Pestaña: stock ---------- */
function Stock({ lista, onNuevo, onAsignar }) {
  return (
    <section>
      <div className="tools">
        <button className="primary" onClick={onNuevo}>Ingresar equipo nuevo</button>
      </div>
      {lista.length === 0 ? (
        <p className="vacio">No hay equipos en stock. Ingresa el primero con el botón de arriba.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Marca</th><th>Modelo</th><th>ID</th><th>Procesador</th><th>RAM</th><th>Almacenamiento</th><th></th></tr>
          </thead>
          <tbody>
            {lista.map((e) => (
              <tr key={e.id}>
                <td data-label="Marca" className="nombre">{e.marca}</td>
                <td data-label="Modelo">{e.modelo}</td>
                <td data-label="ID" className="id">{e.idEquipo}</td>
                <td data-label="Procesador">{e.procesador}</td>
                <td data-label="RAM">{e.ram}</td>
                <td data-label="Almacenamiento">{e.almacenamiento}</td>
                <td><button className="primary sm" onClick={() => onAsignar(e)}>Asignar equipo</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/* ---------- App ---------- */
export default function App() {
  const [equipos, setEquipos] = useState(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("entregados");
  const [modal, setModal] = useState(null);

  useEffect(
    () =>
      onSnapshot(
        collection(db, "equipos"),
        (s) => setEquipos(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
        () => setError("No se pudo leer la base de datos. Revisa la configuración de firebase.js y las reglas de Firestore.")
      ),
    []
  );

  const entregados = useMemo(
    () => (equipos || []).filter((e) => e.estado === "entregado")
      .sort((a, b) => (b.fechaAsignacion || "").localeCompare(a.fechaAsignacion || "")),
    [equipos]
  );
  const stock = useMemo(
    () => (equipos || []).filter((e) => e.estado === "stock").sort((a, b) => a.marca.localeCompare(b.marca)),
    [equipos]
  );

  const cerrar = () => setModal(null);

  return (
    <main>
      <header className="top">
        <h1>Parque de cómputo</h1>
        <p>Quién tiene cada equipo, y qué falta por entregar.</p>
      </header>

      <nav className="tabs" role="tablist">
        {[["entregados", "Entregados", entregados.length], ["stock", "En stock", stock.length]].map(([k, label, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {label} <b>{equipos ? n : "–"}</b>
          </button>
        ))}
      </nav>

      {error ? <p className="error">{error}</p> : !equipos ? <p className="vacio">Cargando inventario…</p> : tab === "entregados"
        ? <Entregados lista={entregados} onComodato={(eq) => setModal({ t: "comodato", eq })} />
        : <Stock lista={stock} onNuevo={() => setModal({ t: "nuevo" })} onAsignar={(eq) => setModal({ t: "asignar", eq })} />}

      {modal?.t === "nuevo" && <NuevoEquipo existentes={equipos} onClose={cerrar} />}
      {modal?.t === "asignar" && <Asignar eq={modal.eq} onClose={cerrar} />}
      {modal?.t === "comodato" && <Comodato eq={modal.eq} onClose={cerrar} />}
    </main>
  );
}
