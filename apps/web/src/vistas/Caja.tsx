import { useEffect, useState } from 'react';
import { api, ErrorApi } from '../api.ts';
import type { Contexto } from '../App.tsx';
import { fechaHora, hora, MEDIOS, pesos } from '../formato.ts';
import { useAvisos } from '../componentes/Avisos.tsx';

interface Cierre {
  id: number;
  caja: string;
  abierto_en: string;
  cerrado_en: string;
  abierto_por: string;
  cerrado_por: string;
  fondo_inicial: number;
  efectivo_esperado: number;
  efectivo_contado: number;
  diferencia: number;
  total_vendido: number;
}

const aNumero = (s: string) => Number(s.replace(/\D/g, '') || 0);

export function Caja({ ctx }: { ctx: Contexto }) {
  const avisar = useAvisos();
  const [cierres, setCierres] = useState<Cierre[]>([]);
  const [monto, setMonto] = useState('');
  const [notas, setNotas] = useState('');
  const [error, setError] = useState('');
  const t = ctx.turno;

  const cargar = () =>
    api
      .get<Cierre[]>('/caja/cierres')
      .then(setCierres)
      .catch(() => undefined);
  useEffect(() => {
    void cargar();
  }, []);

  const abrir = async () => {
    try {
      await api.post('/caja/abrir', { fondo_inicial: aNumero(monto) });
      setMonto('');
      await ctx.recargarTurno();
      avisar('Caja abierta');
      ctx.ir('venta');
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo abrir la caja');
    }
  };
  const cerrar = async () => {
    if (!monto) return setError('Cuenta el efectivo e ingresa el monto');
    try {
      const r = await api.post<{ diferencia: number }>('/caja/cerrar', { efectivo_contado: aNumero(monto), notas: notas || undefined });
      setMonto('');
      setNotas('');
      await Promise.all([ctx.recargarTurno(), cargar()]);
      avisar(
        r.diferencia === 0
          ? 'Caja cerrada y cuadrada'
          : `Caja cerrada con ${r.diferencia > 0 ? 'sobrante' : 'faltante'} de ${pesos(Math.abs(r.diferencia))}`,
        r.diferencia !== 0,
      );
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo cerrar la caja');
    }
  };

  const diferencia = t && monto ? aNumero(monto) - t.efectivo_esperado : null;

  return (
    <main>
      <div className="head">
        <div className="titulo">
          <h1>Caja</h1>
          <p>{t ? `Turno abierto por ${t.abierto_por} a las ${hora(t.abierto_en)}` : 'La caja está cerrada'}</p>
        </div>
      </div>
      <div className="cols">
        {t ? (
          <>
            <section className="panel">
              <h2>Turno en curso</h2>
              <p className="sub">Lo vendido desde la apertura, por medio de pago.</p>
              <div className="stats">
                <div className="stat hero">
                  <small>Total vendido</small>
                  <b className="num">{pesos(t.total_vendido)}</b>
                </div>
                <div className="stat">
                  <small>Ventas</small>
                  <b className="num">{t.ventas}</b>
                </div>
              </div>
              <div className="lista-medios">
                <div>
                  <span>Fondo inicial</span>
                  <span className="num">{pesos(t.fondo_inicial)}</span>
                </div>
                {Object.entries(t.por_medio)
                  .sort((x, y) => y[1] - x[1])
                  .map(([m, v]) => (
                    <div key={m}>
                      <span>{MEDIOS[m]}</span>
                      <span className="num">{pesos(v)}</span>
                    </div>
                  ))}
                {t.devoluciones > 0 && (
                  <div>
                    <span>
                      Devoluciones ({t.devoluciones} {t.devoluciones === 1 ? 'nota de crédito' : 'notas de crédito'})
                    </span>
                    <span className="num">−{pesos(t.total_devuelto)}</span>
                  </div>
                )}
                {t.efectivo_devuelto > 0 && t.efectivo_devuelto !== t.total_devuelto && (
                  <div>
                    <span>Efectivo devuelto</span>
                    <span className="num">−{pesos(t.efectivo_devuelto)}</span>
                  </div>
                )}
                <div>
                  <b>Efectivo esperado en caja</b>
                  <b className="num">{pesos(t.efectivo_esperado)}</b>
                </div>
              </div>
            </section>
            <section className="panel">
              <h2>Cerrar caja (arqueo)</h2>
              <p className="sub">Cuenta el efectivo del cajón y compáralo con lo esperado.</p>
              <div className="form">
                <div className="full">
                  <label htmlFor="ec">Efectivo contado</label>
                  <input
                    id="ec"
                    inputMode="numeric"
                    value={monto}
                    onChange={(e) => setMonto(e.target.value)}
                    placeholder={pesos(t.efectivo_esperado)}
                  />
                </div>
                <div className="full">
                  <label htmlFor="no">Notas (opcional)</label>
                  <input id="no" value={notas} onChange={(e) => setNotas(e.target.value)} />
                </div>
              </div>
              {diferencia !== null && (
                <div className={`change num${diferencia !== 0 ? ' warn' : ''}`}>
                  <span>{diferencia === 0 ? 'Cuadra exacto' : diferencia > 0 ? 'Sobrante' : 'Faltante'}</span>
                  <b>{pesos(Math.abs(diferencia))}</b>
                </div>
              )}
              <div className="err" role="alert">
                {error}
              </div>
              <button className="dark big" style={{ width: '100%' }} onClick={cerrar}>
                Cerrar caja
              </button>
            </section>
          </>
        ) : (
          <section className="panel">
            <h2>Abrir caja</h2>
            <p className="sub">Ingresa el efectivo con que parte el turno (sencillo para dar vuelto).</p>
            <label htmlFor="fi">Fondo inicial</label>
            <input
              id="fi"
              autoFocus
              inputMode="numeric"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              placeholder="$50.000"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void abrir();
                }
              }}
            />
            <div className="err" role="alert">
              {error}
            </div>
            <button className="pri big" style={{ width: '100%' }} onClick={abrir}>
              Abrir caja
            </button>
          </section>
        )}
      </div>
      <section className="panel tabla scroll">
        <div className="cab">
          <h2>Cierres anteriores</h2>
        </div>
        {cierres.length ? (
          <table>
            <thead>
              <tr>
                <th>Cierre</th>
                <th>Caja</th>
                <th>Cerró</th>
                <th className="r">Vendido</th>
                <th className="r">Esperado</th>
                <th className="r">Contado</th>
                <th className="r">Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {cierres.map((c) => (
                <tr key={c.id}>
                  <td>{fechaHora(c.cerrado_en)}</td>
                  <td>{c.caja}</td>
                  <td>{c.cerrado_por}</td>
                  <td className="r num">{pesos(c.total_vendido)}</td>
                  <td className="r num">{pesos(c.efectivo_esperado)}</td>
                  <td className="r num">{pesos(c.efectivo_contado)}</td>
                  <td className="r num">
                    <span className={`chip ${c.diferencia === 0 ? 'ok' : c.diferencia > 0 ? 'aviso' : 'bad'}`}>
                      {c.diferencia === 0 ? 'Cuadra' : pesos(c.diferencia)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="empty">Aún no hay cierres</p>
        )}
      </section>
    </main>
  );
}
