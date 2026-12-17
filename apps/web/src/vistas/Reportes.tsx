import { useCallback, useEffect, useState } from 'react';
import { api, ErrorApi, type Venta } from '../api.ts';
import type { Contexto } from '../App.tsx';
import { cantidad, hora, MEDIOS, pesos } from '../formato.ts';
import { Modal } from '../componentes/Modal.tsx';
import { Boleta } from '../componentes/Boleta.tsx';
import { useAvisos } from '../componentes/Avisos.tsx';

interface Reporte {
  ventas: number; total: number; iva: number; anuladas: number; ticket_promedio: number;
  por_medio: { medio_pago: string; ventas: number; total: number }[];
  mas_vendidos: { nombre: string; cantidad: number; total: number }[];
  por_hora: { hora: number; total: number }[];
}
interface FilaVenta { id: number; folio: number; creado_en: string; medio_pago: string; a_cobrar: number; estado: string; cajero: string; items: number }
interface FilaBitacora { id: number; creado_en: string; usuario: string | null; accion: string; detalle: Record<string, unknown> }

const ACCIONES: Record<string, string> = {
  login: 'Inició sesión', logout: 'Cerró sesión', login_fallido: 'Intento de ingreso fallido', cuenta_bloqueada: 'Cuenta bloqueada',
  venta: 'Venta', venta_anulada: 'Anuló una boleta', caja_abierta: 'Abrió la caja', caja_cerrada: 'Cerró la caja',
  producto_creado: 'Creó un producto', producto_modificado: 'Modificó un producto', stock_ingresado: 'Ingresó stock',
  stock_ajustado: 'Ajustó stock', usuario_creado: 'Creó un usuario', usuario_modificado: 'Modificó un usuario',
  contrasena_cambiada: 'Cambió su contraseña', contrasena_restablecida: 'Restableció una contraseña',
};

function describir(b: FilaBitacora): string {
  const d = b.detalle as Record<string, number | string>;
  const base = ACCIONES[b.accion] ?? b.accion;
  if (b.accion === 'venta') return `${base}: boleta ${d.folio}, ${pesos(Number(d.total))}${d.alcohol_18 ? ', confirmó 18+' : ''}`;
  if (b.accion === 'venta_anulada') return `${base} ${d.folio}: ${d.motivo}`;
  if (b.accion === 'caja_abierta') return `${base} con ${pesos(Number(d.fondo_inicial))}`;
  if (b.accion === 'caja_cerrada') return `${base}, diferencia ${pesos(Number(d.diferencia))}`;
  return base;
}

export function Reportes({ ctx }: { ctx: Contexto }) {
  const avisar = useAvisos();
  const [r, setR] = useState<Reporte | null>(null);
  const [ventas, setVentas] = useState<FilaVenta[]>([]);
  const [log, setLog] = useState<FilaBitacora[]>([]);
  const [ver, setVer] = useState<Venta | null>(null);
  const [anular, setAnular] = useState<FilaVenta | null>(null);
  const [motivo, setMotivo] = useState('');

  const cargar = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      api.get<Reporte>('/reportes/dia'),
      api.get<FilaVenta[]>('/ventas'),
      api.get<FilaBitacora[]>('/bitacora?limite=60'),
    ]);
    setR(a);
    setVentas(b);
    setLog(c);
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const confirmarAnulacion = async () => {
    if (!anular) return;
    try {
      await api.post(`/ventas/${anular.id}/anular`, { motivo });
      avisar(`Boleta ${anular.folio} anulada`);
      setAnular(null);
      setMotivo('');
      await Promise.all([cargar(), ctx.recargarProductos(), ctx.recargarTurno()]);
    } catch (e) {
      avisar(e instanceof ErrorApi ? e.message : 'No se pudo anular', true);
    }
  };

  if (!r) return <p className="cargando">Cargando…</p>;
  const maxMedio = Math.max(1, ...r.por_medio.map((m) => m.total));
  const maxTop = Math.max(1, ...r.mas_vendidos.map((m) => m.total));
  const horas = Array.from({ length: 15 }, (_, i) => i + 8).map((h) => ({ h, total: r.por_hora.find((x) => x.hora === h)?.total ?? 0 }));
  const maxHora = Math.max(1, ...horas.map((h) => h.total));

  return (
    <main>
      <div className="head"><h1>Ventas de hoy: {pesos(r.total)}</h1></div>
      <div className="kpis">
        <div className="kpi hero"><small>Total vendido</small><b className="num">{pesos(r.total)}</b></div>
        <div className="kpi"><small>Ventas</small><b className="num">{r.ventas}</b></div>
        <div className="kpi"><small>Ticket promedio</small><b className="num">{pesos(r.ticket_promedio)}</b></div>
        <div className="kpi"><small>IVA débito</small><b className="num">{pesos(r.iva)}</b></div>
        <div className="kpi"><small>Anuladas</small><b className="num">{r.anuladas}</b></div>
      </div>
      <div className="cols">
        <section className="panel">
          <h2>Por medio de pago</h2>
          <div className="bars">
            {r.por_medio.map((m) => (
              <div key={m.medio_pago} className="bar a">
                <span>{MEDIOS[m.medio_pago]}</span><i style={{ width: `${(m.total / maxMedio) * 100}%` }} /><span className="num">{pesos(m.total)}</span>
              </div>
            ))}
            {!r.por_medio.length && <p className="empty">Sin ventas</p>}
          </div>
        </section>
        <section className="panel">
          <h2>Más vendidos</h2>
          <div className="bars">
            {r.mas_vendidos.map((m) => (
              <div key={m.nombre} className="bar">
                <span title={m.nombre}>{m.nombre}</span><i style={{ width: `${(m.total / maxTop) * 100}%` }} /><span className="num">{pesos(m.total)}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="panel">
          <h2>Ventas por hora</h2>
          <div className="hours">
            {horas.map((h) => (
              <div key={h.h} title={`${h.h}:00 · ${pesos(h.total)}`}><i style={{ height: `${(h.total / maxHora) * 100}%` }} />{h.h}</div>
            ))}
          </div>
        </section>
      </div>
      <div className="cols2">
        <section className="panel scroll">
          <h2>Boletas del día</h2>
          <table className="stack">
            <thead><tr><th>N.º</th><th>Hora</th><th>Cajero</th><th>Pago</th><th className="r">Ítems</th><th className="r">Total</th><th></th></tr></thead>
            <tbody>
              {ventas.map((v) => (
                <tr key={v.id} className={v.estado === 'anulada' ? 'void' : undefined}>
                  <td className="num">{v.folio}</td><td className="num">{hora(v.creado_en)}</td><td>{v.cajero}</td>
                  <td>{MEDIOS[v.medio_pago]}</td><td className="r num">{cantidad(v.items)}</td><td className="r num">{pesos(v.a_cobrar)}</td>
                  <td className="r">
                    <div className="acciones">
                      <button onClick={async () => setVer(await api.get<Venta>(`/ventas/${v.id}`))}>Ver</button>
                      {v.estado === 'emitida' && <button onClick={() => setAnular(v)}>Anular</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!ventas.length && <p className="empty">Aún no hay ventas hoy</p>}
        </section>
        <section className="panel">
          <h2>Bitácora</h2>
          <ul className="log">
            {log.map((b) => (
              <li key={b.id}><time className="num">{hora(b.creado_en)}</time><span><b>{b.usuario ?? 'Sistema'}</b> · {describir(b)}</span></li>
            ))}
          </ul>
        </section>
      </div>
      {ver && (
        <Modal titulo={`Boleta n.º ${ver.folio}`} alCerrar={() => setVer(null)}>
          <Boleta venta={ver} empresa={ctx.empresa} />
          <div className="mfoot"><button className="pri" onClick={() => setVer(null)}>Cerrar</button></div>
        </Modal>
      )}
      {anular && (
        <Modal titulo={`Anular boleta n.º ${anular.folio}`} alCerrar={() => setAnular(null)}>
          <p>Se emite una nota de crédito por {pesos(anular.a_cobrar)} y los productos vuelven al stock. Queda registrado en la bitácora.</p>
          <label htmlFor="mo">Motivo</label>
          <input id="mo" autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void confirmarAnulacion(); } }} />
          <div className="mfoot"><button onClick={() => setAnular(null)}>Volver</button><button className="pri" onClick={confirmarAnulacion}>Anular boleta</button></div>
        </Modal>
      )}
    </main>
  );
}
