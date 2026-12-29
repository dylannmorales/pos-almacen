import { useState, type FormEvent } from 'react';
import { api, type Usuario } from '../api.ts';
import { Icono } from '../componentes/Icono.tsx';

export function Login({ alEntrar }: { alEntrar: (u: Usuario) => void }) {
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setEnviando(true);
    setError('');
    try {
      await api.post('/auth/login', { usuario, password });
      alEntrar(await api.get<Usuario>('/auth/yo'));
    } catch (err) {
      setError((err as Error).message);
      setPassword('');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="acceso">
      <section className="marca">
        <div className="brand">
          <svg width="38" height="38" viewBox="0 0 34 34" aria-hidden="true">
            <rect x="1" y="1" width="32" height="32" rx="8" fill="#c8371e" />
            <g fill="#fff">
              <rect x="7" y="9" width="2" height="16" />
              <rect x="11" y="9" width="1" height="16" />
              <rect x="14" y="9" width="3" height="16" />
              <rect x="19" y="9" width="1" height="16" />
              <rect x="22" y="9" width="2" height="16" />
              <rect x="26" y="9" width="1" height="16" />
            </g>
          </svg>
          <div>
            <b>POS Almacén</b>
            <small>Punto de venta para Chile</small>
          </div>
        </div>
        <div>
          <h1>
            Vende rápido, cuadra la caja <em>sin sorpresas</em>.
          </h1>
          <ul>
            <li>
              <Icono nombre="codigo" />
              Lector de código de barras y teclas F1 a F9
            </li>
            <li>
              <Icono nombre="recibo" />
              IVA 19% y redondeo del efectivo según la ley
            </li>
            <li>
              <Icono nombre="caja" />
              Apertura y cierre de caja con arqueo
            </li>
            <li>
              <Icono nombre="candado" />
              Usuarios con contraseña y bitácora que no se puede borrar
            </li>
          </ul>
        </div>
        <footer>Hecho para almacenes de barrio en Chile</footer>
      </section>
      <section className="formulario">
        <form onSubmit={enviar}>
          <h2>Iniciar sesión</h2>
          <p>Ingresa con tu usuario y contraseña.</p>
          <div>
            <label htmlFor="u">Usuario</label>
            <input id="u" autoComplete="username" autoFocus value={usuario} onChange={(e) => setUsuario(e.target.value)} required />
          </div>
          <div>
            <label htmlFor="p">Contraseña</label>
            <input
              id="p"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <div className="err" role="alert">
            {error}
          </div>
          <button className="pri big" disabled={enviando}>
            Entrar
          </button>
        </form>
      </section>
    </div>
  );
}
