import { useEffect, useState } from 'react';
import { api, ErrorApi, type Rol } from '../api.ts';
import type { Contexto } from '../App.tsx';
import { Modal } from '../componentes/Modal.tsx';
import { iniciales } from '../formato.ts';
import { useAvisos } from '../componentes/Avisos.tsx';

interface FilaUsuario {
  id: number;
  usuario: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
  bloqueado: boolean;
}

export function Usuarios({ ctx }: { ctx: Contexto }) {
  const avisar = useAvisos();
  const [lista, setLista] = useState<FilaUsuario[]>([]);
  const [nuevo, setNuevo] = useState(false);
  const [clave, setClave] = useState<FilaUsuario | null>(null);
  const cargar = () => api.get<FilaUsuario[]>('/usuarios').then(setLista);
  useEffect(() => {
    void cargar();
  }, []);

  const cambiar = async (u: FilaUsuario, cambios: Partial<FilaUsuario>) => {
    try {
      await api.patch(`/usuarios/${u.id}`, cambios);
      await cargar();
    } catch (e) {
      avisar(e instanceof ErrorApi ? e.message : 'No se pudo guardar', true);
    }
  };

  return (
    <main>
      <div className="head">
        <div className="titulo">
          <h1>Usuarios</h1>
          <p>Cada persona entra con su propia contraseña; todo lo que hace queda en la bitácora.</p>
        </div>
        <button className="pri" onClick={() => setNuevo(true)}>
          Nuevo usuario
        </button>
      </div>
      <div className="panel tabla scroll">
        <table>
          <thead>
            <tr>
              <th>Persona</th>
              <th>Rol</th>
              <th>Estado</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {lista.map((u) => (
              <tr key={u.id}>
                <td>
                  <span className="persona-fila">
                    <span className={`avatar${u.rol === 'admin' ? ' b' : ''}`}>{iniciales(u.nombre)}</span>
                    <span>
                      <b>{u.nombre}</b>
                      {u.id === ctx.usuario.id && <span className="tag gris">tú</span>}
                      <small>@{u.usuario}</small>
                    </span>
                  </span>
                </td>
                <td>{u.rol === 'admin' ? 'Administrador' : 'Cajero'}</td>
                <td>
                  {!u.activo ? (
                    <span className="chip bad">
                      <i />
                      Desactivado
                    </span>
                  ) : u.bloqueado ? (
                    <span className="chip aviso">
                      <i />
                      Bloqueado
                    </span>
                  ) : (
                    <span className="chip ok">
                      <i />
                      Activo
                    </span>
                  )}
                </td>
                <td className="r">
                  {u.id !== ctx.usuario.id && (
                    <div className="acciones">
                      <button onClick={() => setClave(u)}>Cambiar contraseña</button>
                      <button className="fantasma" onClick={() => cambiar(u, { activo: !u.activo })}>
                        {u.activo ? 'Desactivar' : 'Activar'}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {nuevo && (
        <Nuevo
          alCerrar={() => setNuevo(false)}
          alGuardar={async () => {
            setNuevo(false);
            await cargar();
            avisar('Usuario creado');
          }}
        />
      )}
      {clave && (
        <Clave
          u={clave}
          alCerrar={() => setClave(null)}
          alGuardar={async () => {
            setClave(null);
            await cargar();
            avisar('Contraseña restablecida');
          }}
        />
      )}
    </main>
  );
}

function Nuevo({ alCerrar, alGuardar }: { alCerrar: () => void; alGuardar: () => void }) {
  const [f, setF] = useState({ usuario: '', nombre: '', rol: 'cajero' as Rol, password: '' });
  const [error, setError] = useState('');
  const guardar = async () => {
    try {
      await api.post('/usuarios', f);
      alGuardar();
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo crear');
    }
  };
  return (
    <Modal titulo="Nuevo usuario" alCerrar={alCerrar}>
      <div className="form">
        <div className="full">
          <label htmlFor="nn">Nombre</label>
          <input id="nn" autoFocus value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} />
        </div>
        <div>
          <label htmlFor="nu">Usuario</label>
          <input id="nu" value={f.usuario} onChange={(e) => setF({ ...f, usuario: e.target.value })} />
        </div>
        <div>
          <label htmlFor="nr">Rol</label>
          <select id="nr" value={f.rol} onChange={(e) => setF({ ...f, rol: e.target.value as Rol })}>
            <option value="cajero">Cajero</option>
            <option value="admin">Administrador</option>
          </select>
        </div>
        <div className="full">
          <label htmlFor="np">Contraseña (mínimo 10 caracteres)</label>
          <input
            id="np"
            type="password"
            autoComplete="new-password"
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
          />
        </div>
      </div>
      <div className="err" role="alert">
        {error}
      </div>
      <div className="mfoot">
        <button onClick={alCerrar}>Cancelar</button>
        <button className="pri" onClick={guardar}>
          Crear
        </button>
      </div>
    </Modal>
  );
}

function Clave({ u, alCerrar, alGuardar }: { u: FilaUsuario; alCerrar: () => void; alGuardar: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const guardar = async () => {
    try {
      await api.post(`/usuarios/${u.id}/contrasena`, { password });
      alGuardar();
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo guardar');
    }
  };
  return (
    <Modal titulo={`Nueva contraseña para ${u.nombre}`} alCerrar={alCerrar}>
      <p>Se cierran sus sesiones abiertas y se desbloquea la cuenta.</p>
      <label htmlFor="cp">Contraseña (mínimo 10 caracteres)</label>
      <input id="cp" type="password" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
      <div className="err" role="alert">
        {error}
      </div>
      <div className="mfoot">
        <button onClick={alCerrar}>Cancelar</button>
        <button className="pri" onClick={guardar}>
          Guardar
        </button>
      </div>
    </Modal>
  );
}
