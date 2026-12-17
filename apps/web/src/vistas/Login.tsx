import { useState, type FormEvent } from 'react';
import { api, type Usuario } from '../api.ts';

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
    <main>
      <div className="panel login">
        <h1>Iniciar sesión</h1>
        <p>Ingresa con tu usuario y contraseña para abrir la caja.</p>
        <form onSubmit={enviar}>
          <div>
            <label htmlFor="u">Usuario</label>
            <input id="u" autoComplete="username" autoFocus value={usuario} onChange={(e) => setUsuario(e.target.value)} required />
          </div>
          <div>
            <label htmlFor="p">Contraseña</label>
            <input id="p" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <div className="err" role="alert">{error}</div>
          <button className="pri big" disabled={enviando}>Entrar</button>
        </form>
      </div>
    </main>
  );
}
