import { useCallback, useEffect, useState } from 'react';
import { api, avisarSesionExpirada, ErrorApi, type Empresa, type Producto, type Turno, type Usuario } from './api.ts';
import { hora } from './formato.ts';
import { Login } from './vistas/Login.tsx';
import { Venta } from './vistas/Venta.tsx';
import { Productos } from './vistas/Productos.tsx';
import { Caja } from './vistas/Caja.tsx';
import { Reportes } from './vistas/Reportes.tsx';
import { Usuarios } from './vistas/Usuarios.tsx';

type Seccion = 'venta' | 'productos' | 'caja' | 'reportes' | 'usuarios';
const SECCIONES: { id: Seccion; nombre: string; admin?: boolean }[] = [
  { id: 'venta', nombre: 'Venta' },
  { id: 'productos', nombre: 'Productos' },
  { id: 'caja', nombre: 'Caja' },
  { id: 'reportes', nombre: 'Reportes', admin: true },
  { id: 'usuarios', nombre: 'Usuarios', admin: true },
];

const seccionDeHash = (): Seccion => {
  const h = location.hash.slice(1) as Seccion;
  return SECCIONES.some((s) => s.id === h) ? h : 'venta';
};

export interface Contexto {
  usuario: Usuario;
  empresa: Empresa;
  turno: Turno | null;
  productos: Producto[];
  recargarTurno: () => Promise<void>;
  recargarProductos: () => Promise<void>;
  ir: (s: Seccion) => void;
}

export function App() {
  const [usuario, setUsuario] = useState<Usuario | null | undefined>(undefined);
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [turno, setTurno] = useState<Turno | null>(null);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [seccion, setSeccion] = useState<Seccion>(seccionDeHash);
  const [reloj, setReloj] = useState(() => new Date());

  useEffect(() => {
    avisarSesionExpirada(() => setUsuario(null));
    api.get<Usuario>('/auth/yo').then(setUsuario, () => setUsuario(null));
    const cambio = () => setSeccion(seccionDeHash());
    window.addEventListener('hashchange', cambio);
    const t = setInterval(() => setReloj(new Date()), 20000);
    return () => {
      window.removeEventListener('hashchange', cambio);
      clearInterval(t);
    };
  }, []);

  const recargarTurno = useCallback(async () => {
    setTurno((await api.get<{ turno: Turno | null }>('/caja/actual')).turno);
  }, []);
  const recargarProductos = useCallback(async () => {
    setProductos(await api.get<Producto[]>('/productos?limite=500'));
  }, []);

  useEffect(() => {
    if (!usuario) return;
    api.get<Empresa>('/empresa').then(setEmpresa).catch(() => undefined);
    recargarTurno().catch(() => undefined);
    recargarProductos().catch(() => undefined);
  }, [usuario, recargarTurno, recargarProductos]);

  const salir = async () => {
    await api.post('/auth/logout').catch((e) => e instanceof ErrorApi || Promise.reject(e));
    setUsuario(null);
  };

  if (usuario === undefined) return <p className="cargando">Cargando…</p>;
  if (usuario === null) return <Login alEntrar={setUsuario} />;
  if (!empresa) return <p className="cargando">Cargando…</p>;

  const esAdmin = usuario.rol === 'admin';
  const visible = SECCIONES.find((s) => s.id === seccion && (!s.admin || esAdmin)) ? seccion : 'venta';
  const ir = (s: Seccion) => {
    location.hash = s;
  };
  const ctx: Contexto = { usuario, empresa, turno, productos, recargarTurno, recargarProductos, ir };
  const bajos = productos.filter((p) => p.stock_bajo).length;

  return (
    <>
      <header className="top">
        <div className="brand">
          <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
            <rect x="1" y="1" width="32" height="32" rx="8" fill="#c8371e" />
            <g fill="#fff">
              <rect x="7" y="9" width="2" height="16" /><rect x="11" y="9" width="1" height="16" /><rect x="14" y="9" width="3" height="16" />
              <rect x="19" y="9" width="1" height="16" /><rect x="22" y="9" width="2" height="16" /><rect x="26" y="9" width="1" height="16" />
            </g>
          </svg>
          <div>
            <b>{empresa.razon_social}</b>
            <small>Punto de venta · {usuario.caja}</small>
          </div>
        </div>
        <nav aria-label="Secciones">
          {SECCIONES.filter((s) => !s.admin || esAdmin).map((s) => (
            <a key={s.id} href={`#${s.id}`} aria-current={visible === s.id ? 'page' : undefined}>
              {s.nombre}
              {s.id === 'productos' && bajos > 0 && <span className="badge">{bajos}</span>}
            </a>
          ))}
        </nav>
        <div id="who">
          <span className={`pill ${turno ? 'on' : 'off'}`}>{turno ? 'Caja abierta' : 'Caja cerrada'}</span>
          <span>{usuario.nombre}</span>
          <button onClick={salir}>Salir</button>
        </div>
      </header>
      {!empresa.boleta.valida_ante_sii && (
        <div className="demo">Modo demostración · boletas y pagos con tarjeta simulados, sin validez ante el SII</div>
      )}
      {visible === 'venta' && <Venta ctx={ctx} />}
      {visible === 'productos' && <Productos ctx={ctx} />}
      {visible === 'caja' && <Caja ctx={ctx} />}
      {visible === 'reportes' && <Reportes ctx={ctx} />}
      {visible === 'usuarios' && <Usuarios ctx={ctx} />}
      <footer className="sb">
        <span>{usuario.caja}</span>
        <span>{usuario.nombre} · {esAdmin ? 'Administrador' : 'Cajero'}</span>
        <span>{turno ? `Turno abierto desde las ${hora(turno.abierto_en)}` : 'Caja cerrada'}</span>
        {turno && <span>{turno.ventas} ventas en el turno</span>}
        {bajos > 0 && <a href="#productos">{bajos} productos con stock bajo</a>}
        <span className="clk">
          {reloj.toLocaleString('es-CL', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
        </span>
      </footer>
    </>
  );
}
