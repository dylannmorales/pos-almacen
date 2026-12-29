import { useCallback, useEffect, useState } from 'react';
import { api, ErrorApi, type Venta } from '../api.ts';
import type { Contexto } from '../App.tsx';
import { cantidad, diaChile, hora, iniciales, MEDIOS, pesos } from '../formato.ts';
import { Icono } from '../componentes/Icono.tsx';
import { Modal } from '../componentes/Modal.tsx';
import { Boleta } from '../componentes/Boleta.tsx';
import { useAvisos } from '../componentes/Avisos.tsx';

interface Reporte {
  ventas: number;
  total: number;
  iva: number;
  anuladas: number;
  ticket_promedio: number;
  por_medio: { medio_pago: string; ventas: number; total: number }[];
  mas_vendidos: { nombre: string; cantidad: number; total: number }[];
  por_hora: { hora: number; total: number }[];
}
interface FilaVenta {
  id: number;
  folio: number;
  creado_en: string;
  medio_pago: string;
  a_cobrar: number;
  estado: string;
  cajero: string;
  items: number;
}
interface FilaBitacora {
  id: number;
  creado_en: string;
  usuario: string | null;
  accion: string;
  detalle: Record<string, unknown>;
}

const ACCIONES: Record<string, string> = {
  login: 'Inició sesión',
  logout: 'Cerró sesión',
  login_fallido: 'Intento de ingreso fallido',
  cuenta_bloqueada: 'Cuenta bloqueada',
  venta: 'Venta',
  venta_anulada: 'Anuló una boleta',
  caja_abierta: 'Abrió la caja',
  caja_cerrada: 'Cerró la caja',
  producto_creado: 'Creó un producto',
  producto_modificado: 'Modificó un producto',
  stock_ingresado: 'Ingresó stock',
  stock_ajustado: 'Ajustó stock',
  usuario_creado: 'Creó un usuario',
  usuario_modificado: 'Modificó un usuario',
  contrasena_cambiada: 'Cambió su contraseña',
  contrasena_restablecida: 'Restableció una contraseña',
  login_bloqueado: 'Intento de ingreso con la cuenta bloqueada',
  pago_reversado: 'Venta no completada, cargo reversado',
  reversa_pendiente: 'Venta no completada: falta reversar el cargo en el terminal',
  reembolso_tarjeta: 'Devolvió el pago a la tarjeta',
  reembolso_pendiente: 'Falta devolver el pago a la tarjeta en el terminal',
};

function describir(b: FilaBitacora): string {
  const d = b.detalle as Record<string, number | string>;
  const base = ACCIONES[b.accion] ?? b.accion;
  if (b.accion === 'venta') return `${base}: boleta ${d.folio}, ${pesos(Number(d.total))}${d.alcohol_18 ? ', confirmó 18+' : ''}`;
  if (b.accion === 'venta_anulada')
    return `${base} ${d.folio}${d.nota_credito ? ` con nota de crédito ${d.nota_credito}` : ''}: ${d.motivo}`;
  if (b.accion === 'pago_reversado' || b.accion === 'reversa_pendiente')
    return `${base}: ${pesos(Number(d.monto))}, autorización ${d.codigo_autorizacion}`;
  if (b.accion === 'caja_abierta') return `${base} con ${pesos(Number(d.fondo_inicial))}`;
  if (b.accion === 'caja_cerrada') return `${base}, diferencia ${pesos(Number(d.diferencia))}`;
  return base;
}

export function Reportes({ ctx }: { ctx: Contexto }) {
  const avisar = useAvisos();
  const [r, setR] = useState<Reporte | null>(null);
  const [ayer, setAyer] = useState<Reporte | null>(null);
  const [ventas, setVentas] = useState<FilaVenta[]>([]);
  const [log, setLog] = useState<FilaBitacora[]>([]);
  const [ver, setVer] = useState<Venta | null>(null);
  const [anular, setAnular] = useState<FilaVenta | null>(null);
  const [motivo, setMotivo] = useState('');

  const cargar = useCallback(async () => {
    const [a, b, c, d] = await Promise.all([
      api.get<Reporte>('/reportes/dia'),
      api.get<FilaVenta[]>('/ventas'),
      api.get<FilaBitacora[]>('/bitacora?limite=60'),
      api.get<Reporte>(`/reportes/dia?fecha=${diaChile(-1)}`),
    ]);
    setAyer(d);
    setR(a);
    setVentas(b);
    setLog(c);
  }, []);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const confirmarAnulacion = async () => {
    if (!anular) return;
    try {
      const v = await api.post<Venta>(`/ventas/${anular.id}/anular`, { motivo });
      if (v.reembolso_estado === 'pendiente') {
        avisar(
          `Nota de crédito ${v.nota_credito_folio} emitida. Falta devolver ${pesos(v.monto_devuelto ?? 0)} al cliente por ${MEDIOS[v.medio_pago]}`,
          true,
        );
      } else {
        avisar(`Boleta ${anular.folio} anulada con la nota de crédito ${v.nota_credito_folio}`);
      }
      setAnular(null);
      setMotivo('');
      await Promise.all([cargar(), ctx.recargarProductos(), ctx.recargarTurno()]);
    } catch (e) {
      avisar(e instanceof ErrorApi ? e.message : 'No se pudo anular', true);
    }
  };

  const verBoleta = async (id: number) => {
    try {
      setVer(await api.get<Venta>(`/ventas/${id}`));
    } catch (e) {
      avisar(e instanceof ErrorApi ? e.message : 'No se pudo abrir la boleta', true);
    }
  };

  if (!r) return <p className="cargando">Cargando…</p>;
  const maxMedio = Math.max(1, ...r.por_medio.map((m) => m.total));
  const maxTop = Math.max(1, ...r.mas_vendidos.map((m) => m.total));
  const horas = Array.from({ length: 14 }, (_, i) => i + 8).map((h) => ({ h, total: r.por_hora.find((x) => x.hora === h)?.total ?? 0 }));
  const maxHora = Math.max(1, ...horas.map((h) => h.total));
  const pico = horas.reduce((m, h) => (h.total > m.total ? h : m), horas[0]!);
  const delta = (hoy: number, antes: number | undefined) => {
    if (!antes) return null;
    const pct = Math.round(((hoy - antes) / antes) * 100);
    return (
      <span className={`delta ${pct >= 0 ? 'sube' : 'baja'}`}>
        <Icono nombre={pct >= 0 ? 'arriba' : 'abajo'} tam={12} />
        {Math.abs(pct)}% vs. ayer
      </span>
    );
  };
  const fecha = new Date().toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Santiago' });
  const hoyTexto = fecha.charAt(0).toUpperCase() + fecha.slice(1);

  return (
    <main>
      <div className="head">
        <div className="titulo">
          <h1>Ventas de hoy</h1>
          <p>{hoyTexto}</p>
        </div>
      </div>
      <div className="kpis">
        <div className="kpi hero">
          <small>Total vendido</small>
          <b className="num">{pesos(r.total)}</b>
          {delta(r.total, ayer?.total)}
        </div>
        <div className="kpi">
          <small>Ventas</small>
          <b className="num">{r.ventas}</b>
          {delta(r.ventas, ayer?.ventas)}
        </div>
        <div className="kpi">
          <small>Ticket promedio</small>
          <b className="num">{pesos(r.ticket_promedio)}</b>
          {delta(r.ticket_promedio, ayer?.ticket_promedio)}
        </div>
        <div className="kpi">
          <small>IVA débito</small>
          <b className="num">{pesos(r.iva)}</b>
          <span className="delta">Para el F29 del mes</span>
        </div>
        <div className="kpi">
          <small>Boletas anuladas</small>
          <b className="num">{r.anuladas}</b>
          <span className="delta">Con motivo en la bitácora</span>
        </div>
      </div>
      <div className="cols">
        <section className="panel">
          <h2>Por medio de pago</h2>
          <p className="sub">Monto cobrado en cada medio</p>
          <div className="bars">
            {r.por_medio.map((m) => (
              <div key={m.medio_pago} className="bar a">
                <span>
                  {MEDIOS[m.medio_pago]} · {m.ventas} ventas
                </span>
                <span className="num">{pesos(m.total)}</span>
                <div className="pista">
                  <i style={{ width: `${(m.total / maxMedio) * 100}%` }} />
                </div>
              </div>
            ))}
            {!r.por_medio.length && <p className="empty">Sin ventas</p>}
          </div>
        </section>
        <section className="panel">
          <h2>Más vendidos</h2>
          <p className="sub">Productos que más recaudaron hoy</p>
          <div className="bars">
            {r.mas_vendidos.slice(0, 6).map((m) => (
              <div key={m.nombre} className="bar">
                <span title={m.nombre}>{m.nombre}</span>
                <span className="num">{pesos(m.total)}</span>
                <div className="pista">
                  <i style={{ width: `${(m.total / maxTop) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="panel">
          <h2>Ventas por hora</h2>
          <p className="sub">{pico.total ? `La hora más fuerte fue a las ${pico.h}:00 con ${pesos(pico.total)}` : 'Sin ventas todavía'}</p>
          <div className="hours">
            {horas.map((h) => (
              <div key={h.h} className={h === pico && h.total ? 'pico' : undefined} title={`${h.h}:00 · ${pesos(h.total)}`}>
                <i style={{ height: `calc(${(h.total / maxHora) * 100}% - 22px)` }} />
                {h.h}
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="cols2">
        <section className="panel tabla scroll">
          <div className="cab">
            <h2>Boletas del día</h2>
            <span className="chip">{ventas.length} boletas</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>N.º</th>
                <th>Hora</th>
                <th>Cajero</th>
                <th>Pago</th>
                <th className="r">Ítems</th>
                <th className="r">Total</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {ventas.map((v) => (
                <tr key={v.id} className={v.estado === 'anulada' ? 'void' : undefined}>
                  <td className="num">
                    <b>{v.folio}</b>
                  </td>
                  <td className="num mut">{hora(v.creado_en)}</td>
                  <td>
                    <span className="persona-fila">
                      <span className="avatar">{iniciales(v.cajero)}</span>
                      {v.cajero}
                    </span>
                  </td>
                  <td>
                    {v.estado === 'anulada' ? (
                      <span className="chip bad">Anulada</span>
                    ) : (
                      <span className="chip">{MEDIOS[v.medio_pago]}</span>
                    )}
                  </td>
                  <td className="r num mut">{cantidad(v.items)}</td>
                  <td className="r num tachar">
                    <b>{pesos(v.a_cobrar)}</b>
                  </td>
                  <td className="r">
                    <div className="acciones">
                      <button onClick={() => verBoleta(v.id)}>Ver</button>
                      {v.estado === 'emitida' && (
                        <button className="fantasma" onClick={() => setAnular(v)}>
                          Anular
                        </button>
                      )}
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
          <p className="sub">Registro de auditoría; nadie lo puede editar ni borrar</p>
          <ul className="log">
            {log.map((b) => (
              <li key={b.id}>
                <time className="num">{hora(b.creado_en)}</time>
                <span>
                  <b>{b.usuario ?? 'Sistema'}</b> · {describir(b)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {ver && (
        <Modal titulo={`Boleta n.º ${ver.folio}`} alCerrar={() => setVer(null)}>
          <Boleta venta={ver} empresa={ctx.empresa} />
          <div className="mfoot">
            <button className="pri" onClick={() => setVer(null)}>
              Cerrar
            </button>
          </div>
        </Modal>
      )}
      {anular && (
        <Modal titulo={`Anular boleta n.º ${anular.folio}`} alCerrar={() => setAnular(null)}>
          <p>
            Se emite una nota de crédito por {pesos(anular.a_cobrar)} y los productos vuelven al stock. La devolución se registra en la caja
            abierta y queda en la bitácora.
          </p>
          <label htmlFor="mo">Motivo</label>
          <input
            id="mo"
            autoFocus
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void confirmarAnulacion();
              }
            }}
          />
          <div className="mfoot">
            <button onClick={() => setAnular(null)}>Volver</button>
            <button className="pri" onClick={confirmarAnulacion}>
              Anular boleta
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
