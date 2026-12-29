import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as KE } from 'react';
import { calcularTotales, redondearEfectivo, validarCodigo } from '@pos/core';
import { api, ErrorApi, type MedioPago, type Producto, type Venta as TVenta } from '../api.ts';
import type { Contexto } from '../App.tsx';
import { cantidad as fmtCant, colorCategoria, MEDIOS, pesos } from '../formato.ts';
import { Icono } from '../componentes/Icono.tsx';
import { Modal } from '../componentes/Modal.tsx';
import { Boleta } from '../componentes/Boleta.tsx';
import { CodigoBarras } from '../componentes/CodigoBarras.tsx';
import { useAvisos } from '../componentes/Avisos.tsx';

interface Linea {
  p: Producto;
  cantidad: number;
}
type Ventana =
  | { tipo: 'buscar'; texto: string }
  | { tipo: 'cantidad' }
  | { tipo: 'precio' }
  | { tipo: 'alcohol'; p: Producto; cantidad: number }
  | { tipo: 'cobrar' }
  | { tipo: 'boleta'; venta: TVenta; nueva: boolean }
  | { tipo: 'ayuda' }
  | null;

const TECLAS: [string, string, string][] = [
  ['F1', 'Ayuda', 'ayuda'],
  ['F2', 'Cobrar', 'cobrar'],
  ['F3', 'Buscar', 'buscar'],
  ['F4', 'Cantidad', 'cantidad'],
  ['F5', 'Precio', 'precio'],
  ['F6', 'En espera', 'espera'],
  ['F7', 'Anular línea', 'anular'],
  ['F8', 'Cancelar', 'cancelar'],
  ['F9', 'Reimprimir', 'reimprimir'],
];

export function Venta({ ctx }: { ctx: Contexto }) {
  const avisar = useAvisos();
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [sel, setSel] = useState(-1);
  const [espera, setEspera] = useState<Linea[][]>([]);
  const [ultimo, setUltimo] = useState<Producto | null>(null);
  const [alcoholOk, setAlcoholOk] = useState(false);
  const [ventana, setVentana] = useState<Ventana>(null);
  const [destello, setDestello] = useState(0);
  const scan = useRef<HTMLInputElement>(null);

  const porCodigo = useMemo(() => new Map(ctx.productos.map((p) => [p.codigo, p])), [ctx.productos]);
  const favoritos = useMemo(() => ctx.productos.filter((p) => !p.pesable).slice(0, 6), [ctx.productos]);
  const totales = useMemo(
    () =>
      calcularTotales(
        lineas.map((l) => ({ codigo: l.p.codigo, nombre: l.p.nombre, precioUnitario: l.p.precio, cantidad: l.cantidad })),
        'debito',
      ),
    [lineas],
  );
  const articulos = lineas.reduce((s, l) => s + (l.p.pesable ? 1 : l.cantidad), 0);

  const enfocar = () => scan.current?.focus();
  const cerrar = useCallback(() => setVentana(null), []);

  const agregar = useCallback(
    (p: Producto, cant = 1, confirmado = false) => {
      if (p.es_alcohol && !alcoholOk && !confirmado) {
        setVentana({ tipo: 'alcohol', p, cantidad: cant });
        return;
      }
      setLineas((ls) => {
        const i = ls.findIndex((l) => l.p.id === p.id);
        if (i >= 0 && !p.pesable) {
          const nuevas = ls.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + cant } : l));
          setSel(i);
          return nuevas;
        }
        setSel(ls.length);
        return [...ls, { p, cantidad: cant }];
      });
      setUltimo(p);
      setDestello((d) => d + 1);
    },
    [alcoholOk],
  );

  const leerEscaneo = (texto: string) => {
    const t = texto.trim();
    if (!t) return;
    const m = /^(\d+(?:[.,]\d+)?)\*(.+)$/.exec(t);
    const cant = m ? Number(m[1]!.replace(',', '.')) : 1;
    const codigo = (m ? m[2]! : t).trim();
    const p = porCodigo.get(codigo) ?? porCodigo.get(codigo.toUpperCase());
    if (p) {
      if (!p.pesable && !Number.isInteger(cant)) return avisar(`${p.nombre} se vende por unidad`, true);
      return agregar(p, cant);
    }
    if (/[a-záéíóúñ ]/i.test(codigo) && !/^[A-Z0-9-]+$/.test(codigo)) return setVentana({ tipo: 'buscar', texto: codigo });
    const v = validarCodigo(codigo);
    avisar(v.valido ? `No hay un producto con el código ${codigo}` : `${v.motivo}: vuelve a escanear`, true);
  };

  const accion = useCallback(
    async (a: string) => {
      switch (a) {
        case 'ayuda':
          return setVentana({ tipo: 'ayuda' });
        case 'cobrar':
          return lineas.length ? setVentana({ tipo: 'cobrar' }) : avisar('No hay productos en la venta', true);
        case 'buscar':
          return setVentana({ tipo: 'buscar', texto: '' });
        case 'cantidad':
          return sel >= 0 ? setVentana({ tipo: 'cantidad' }) : avisar('Elige una línea', true);
        case 'precio':
          return setVentana({ tipo: 'precio' });
        case 'espera':
          if (lineas.length) {
            setEspera((e) => [...e, lineas]);
            setLineas([]);
            setSel(-1);
            avisar('Venta dejada en espera');
          } else if (espera.length) {
            setLineas(espera.at(-1)!);
            setEspera((e) => e.slice(0, -1));
            avisar('Venta recuperada');
          } else avisar('No hay ventas en espera', true);
          return enfocar();
        case 'anular':
          if (sel < 0) return avisar('Elige una línea', true);
          setLineas((ls) => ls.filter((_, i) => i !== sel));
          setSel((s) => Math.max(-1, Math.min(s, lineas.length - 2)));
          return enfocar();
        case 'cancelar':
          if (!lineas.length) return;
          setLineas([]);
          setSel(-1);
          setAlcoholOk(false);
          avisar('Venta cancelada');
          return enfocar();
        case 'reimprimir':
          try {
            setVentana({ tipo: 'boleta', venta: await api.get<TVenta>('/ventas/ultima'), nueva: false });
          } catch {
            avisar('Aún no hay ventas en esta caja', true);
          }
      }
    },
    [lineas, sel, espera, avisar],
  );

  useEffect(() => {
    if (ventana) return;
    const tecla = (e: KeyboardEvent) => {
      const t = TECLAS.find(([k]) => k === e.key);
      if (t) {
        e.preventDefault();
        void accion(t[2]);
      } else if (e.key === 'Delete') {
        e.preventDefault();
        void accion('anular');
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        setSel((s) => Math.max(0, Math.min(lineas.length - 1, s + (e.key === 'ArrowUp' ? -1 : 1))));
      } else if ((e.key === '+' || e.key === '-') && document.activeElement === scan.current && !scan.current?.value && sel >= 0) {
        e.preventDefault();
        setLineas((ls) =>
          ls.map((l, i) => (i === sel ? { ...l, cantidad: Math.max(l.p.pesable ? 0.001 : 1, l.cantidad + (e.key === '+' ? 1 : -1)) } : l)),
        );
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [ventana, accion, lineas.length, sel]);

  // El lector escribe donde esté el foco. Tiene que volver al campo en el mismo instante en que
  // se abre la caja o se cierra una ventana: con un setTimeout, en un PC lento se perdían los
  // primeros dígitos del siguiente escaneo.
  const listaParaEscanear = ctx.turno !== null && ventana === null;
  useLayoutEffect(() => {
    if (listaParaEscanear) enfocar();
  }, [listaParaEscanear]);

  if (!ctx.turno) {
    return (
      <main>
        <div className="panel locked">
          <Icono nombre="candado" tam={40} />
          <h1>La caja está cerrada</h1>
          <p>Para vender, abre la caja e ingresa el fondo inicial de efectivo.</p>
          <button className="pri" onClick={() => ctx.ir('caja')}>
            Ir a abrir caja
          </button>
        </div>
      </main>
    );
  }

  const ventaTerminada = async (v: TVenta) => {
    setLineas([]);
    setSel(-1);
    setAlcoholOk(false);
    setVentana({ tipo: 'boleta', venta: v, nueva: true });
    await Promise.all([ctx.recargarProductos(), ctx.recargarTurno()]);
  };

  return (
    <main className="pos">
      <section className="tk" aria-label="Venta actual">
        <div className="scanbar">
          <label htmlFor="scan" className="sr">
            Código de barras
          </label>
          <div className="buscador">
            <Icono nombre="codigo" tam={22} />
            <input
              id="scan"
              ref={scan}
              autoComplete="off"
              spellCheck={false}
              placeholder="Escanea o escribe un código"
              onKeyDown={(e: KE<HTMLInputElement>) => {
                if (e.key === 'Enter') {
                  // Sin esto, el Enter del lector "hace clic" en el botón de la ventana que se abre.
                  e.preventDefault();
                  leerEscaneo(e.currentTarget.value);
                  e.currentTarget.value = '';
                }
              }}
            />
          </div>
          <span className="ayuda">
            <kbd>3*</kbd> varias unidades · <kbd>F3</kbd> buscar
          </span>
        </div>
        <div className="tkt">
          {lineas.length ? (
            <table>
              <thead>
                <tr>
                  <th className="r">#</th>
                  <th>Código</th>
                  <th>Descripción</th>
                  <th className="r">Cant.</th>
                  <th className="r">Precio unit.</th>
                  <th className="r">Total</th>
                </tr>
              </thead>
              <tbody>
                {lineas.map((l, i) => (
                  <tr
                    key={l.p.id + '-' + i}
                    className={i === sel ? 'sel' : undefined}
                    onClick={() => setSel(i)}
                    onDoubleClick={() => {
                      setSel(i);
                      setVentana({ tipo: 'cantidad' });
                    }}
                  >
                    <td className="r num">{i + 1}</td>
                    <td className="num cod">{l.p.codigo}</td>
                    <td>
                      {l.p.nombre}
                      {l.p.es_alcohol && <span className="tag">18+</span>}
                    </td>
                    <td className="r num">
                      <b>{fmtCant(l.cantidad)}</b>
                      {l.p.pesable && ' kg'}
                    </td>
                    <td className="r num">{pesos(l.p.precio)}</td>
                    <td className="r num">
                      <b>{pesos(Math.round(l.p.precio * l.cantidad))}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="vacio">
              <Icono nombre="codigo" tam={56} />
              <b>Lista para vender</b>
              <span>Escanea un producto o presiona F3 para buscarlo por nombre.</span>
            </div>
          )}
        </div>
      </section>
      <aside className="side">
        <div className="lcd" aria-live="polite">
          <div className="lt">
            <span>Total</span>
            <span className="num">
              {fmtCant(articulos)} artículos · {lineas.length} líneas
            </span>
          </div>
          <div className="lv num">{pesos(totales.total)}</div>
          <div className="lr num">
            <span>
              Neto<b>{pesos(totales.neto)}</b>
            </span>
            <span>
              IVA 19%<b>{pesos(totales.iva)}</b>
            </span>
            <span>
              En efectivo<b>{pesos(redondearEfectivo(totales.total))}</b>
            </span>
          </div>
        </div>
        <button className="pri big" onClick={() => accion('cobrar')}>
          <kbd>F2</kbd>Cobrar
        </button>
        <div key={destello} className={`panel lastp${destello ? ' flash' : ''}`}>
          <div className="bc">
            <CodigoBarras codigo={ultimo?.codigo ?? ''} />
            {ultimo && <span>{ultimo.codigo}</span>}
          </div>
          <div>
            <small>Último producto</small>
            {ultimo ? (
              <>
                <div className="nom">{ultimo.nombre}</div>
                <b className="num">{pesos(ultimo.precio)}</b>
                <small className={ultimo.stock_bajo ? 'warn' : undefined}>
                  Stock {fmtCant(ultimo.stock)}
                  {ultimo.stock_bajo && ' · bajo'}
                </small>
              </>
            ) : (
              <div className="nom">Aún no se escanea nada</div>
            )}
          </div>
        </div>
        <div className="panel rapidas">
          <h2>Teclas rápidas</h2>
          <div className="fav">
            {favoritos.map((p) => (
              <button
                key={p.id}
                style={{ ['--cat' as string]: colorCategoria(p.categoria) }}
                onClick={() => {
                  agregar(p);
                  enfocar();
                }}
              >
                <span>{p.nombre}</span>
                <b className="num">{pesos(p.precio)}</b>
              </button>
            ))}
          </div>
        </div>
      </aside>
      <div className="fkeys" role="toolbar" aria-label="Funciones">
        {TECLAS.map(([k, nombre, a]) => (
          <button key={k} onClick={() => accion(a)}>
            <kbd>{k}</kbd>
            {nombre}
            {a === 'espera' && espera.length > 0 && (
              <>
                &nbsp;<span className="badge">{espera.length}</span>
              </>
            )}
          </button>
        ))}
      </div>

      {ventana?.tipo === 'buscar' && (
        <Buscar
          productos={ctx.productos}
          inicial={ventana.texto}
          alCerrar={cerrar}
          alElegir={(p) => {
            cerrar();
            agregar(p);
          }}
        />
      )}
      {ventana?.tipo === 'precio' && (
        <Buscar productos={ctx.productos} inicial="" soloPrecio alCerrar={cerrar} alElegir={() => undefined} />
      )}
      {ventana?.tipo === 'cantidad' && lineas[sel] && (
        <Cantidad
          linea={lineas[sel]}
          alCerrar={cerrar}
          alGuardar={(n) => {
            setLineas((ls) => (n === 0 ? ls.filter((_, i) => i !== sel) : ls.map((l, i) => (i === sel ? { ...l, cantidad: n } : l))));
            cerrar();
          }}
        />
      )}
      {ventana?.tipo === 'alcohol' && (
        <ConfirmarEdad
          producto={ventana.p}
          alCerrar={cerrar}
          alConfirmar={() => {
            setAlcoholOk(true);
            agregar(ventana.p, ventana.cantidad, true);
            cerrar();
          }}
        />
      )}
      {ventana?.tipo === 'cobrar' && (
        <Cobrar lineas={lineas} total={totales.total} alcohol={alcoholOk} alCerrar={cerrar} alTerminar={ventaTerminada} />
      )}
      {ventana?.tipo === 'boleta' && (
        <Modal titulo={ventana.nueva ? 'Venta registrada' : `Boleta n.º ${ventana.venta.folio}`} alCerrar={cerrar}>
          <Boleta venta={ventana.venta} empresa={ctx.empresa} />
          <div className="mfoot">
            <button className="pri" autoFocus onClick={cerrar}>
              {ventana.nueva ? 'Nueva venta' : 'Cerrar'}
            </button>
          </div>
        </Modal>
      )}
      {ventana?.tipo === 'ayuda' && (
        <Modal titulo="Atajos de teclado" alCerrar={cerrar}>
          <div className="keys">
            {TECLAS.map(([k, n]) => (
              <Fragment key={k}>
                <kbd>{k}</kbd>
                <span>{n}</span>
              </Fragment>
            ))}
            <kbd>↑ ↓</kbd>
            <span>Elegir una línea</span>
            <kbd>+ −</kbd>
            <span>Sumar o restar una unidad</span>
            <kbd>3*código</kbd>
            <span>Agregar varias unidades</span>
            <kbd>Esc</kbd>
            <span>Cerrar la ventana</span>
          </div>
          <div className="mfoot">
            <button className="pri" onClick={cerrar}>
              Entendido
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}

function Buscar({
  productos,
  inicial,
  soloPrecio,
  alCerrar,
  alElegir,
}: {
  productos: Producto[];
  inicial: string;
  soloPrecio?: boolean;
  alCerrar: () => void;
  alElegir: (p: Producto) => void;
}) {
  const [q, setQ] = useState(inicial);
  const [i, setI] = useState(0);
  const texto = q.trim().toLowerCase();
  const lista = productos
    .filter(
      (p) => !texto || p.nombre.toLowerCase().includes(texto) || p.categoria.toLowerCase().includes(texto) || p.codigo.includes(texto),
    )
    .slice(0, 30);
  const elegido = lista[Math.min(i, lista.length - 1)];
  return (
    <Modal titulo={soloPrecio ? 'Consultar precio' : 'Buscar producto'} alCerrar={alCerrar}>
      <input
        autoFocus
        value={q}
        placeholder="Nombre, categoría o código"
        onChange={(e) => {
          setQ(e.target.value);
          setI(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setI((x) => Math.min(x + 1, lista.length - 1));
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setI((x) => Math.max(x - 1, 0));
          }
          if (e.key === 'Enter' && elegido && !soloPrecio) {
            e.preventDefault();
            alElegir(elegido);
          }
        }}
      />
      {soloPrecio && elegido && (
        <div className="pcbox">
          <small>{elegido.nombre}</small>
          <b className="num">{pesos(elegido.precio)}</b>
          <small>Stock {fmtCant(elegido.stock)}</small>
        </div>
      )}
      <div className="flist">
        {lista.map((p, j) => (
          <button key={p.id} className={p === elegido ? 'on' : undefined} onClick={() => (soloPrecio ? setI(j) : alElegir(p))}>
            <span>
              {p.nombre}
              <small>
                {p.categoria} · {p.codigo}
              </small>
            </span>
            <span className="num">
              {pesos(p.precio)}
              <small>Stock {fmtCant(p.stock)}</small>
            </span>
          </button>
        ))}
        {!lista.length && <p className="empty">Sin resultados</p>}
      </div>
    </Modal>
  );
}

/**
 * Confirmar que el cliente es mayor de 18. Tiene que ser a propósito: el lector termina cada
 * escaneo con Enter, así que si Enter confirmara, escanear el siguiente producto bastaría para
 * saltarse el control. Se confirma con F10, que un lector no envía, o con el botón.
 */
function ConfirmarEdad({ producto, alCerrar, alConfirmar }: { producto: Producto; alCerrar: () => void; alConfirmar: () => void }) {
  const ventana = useRef<HTMLDivElement>(null);
  const [escaneoIgnorado, setEscaneoIgnorado] = useState(false);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      // El Enter que abrió esta ventana, ya atendido por el campo del lector, todavía llega hasta aquí.
      if (e.defaultPrevented) return;
      if (e.key === 'F10') {
        e.preventDefault();
        if (!e.repeat) alConfirmar();
      } else if (e.key.length === 1 && e.key !== ' ') {
        // Empezó un escaneo: si un botón estaba elegido, su Enter final lo apretaría.
        ventana.current?.focus();
      } else if (e.key === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) {
        e.preventDefault();
        setEscaneoIgnorado(true);
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alConfirmar]);
  return (
    <Modal titulo="Venta de alcohol" alCerrar={alCerrar} enfocarVentana={ventana}>
      <p>
        <b>{producto.nombre}</b> es una bebida alcohólica. Confirma que el cliente es mayor de 18 años (Ley 19.925). Si hay duda, pide su
        carnet.
      </p>
      <div className="err" role="alert">
        {escaneoIgnorado && 'Primero responde con F10 o con los botones. Si escaneaste otro producto, vuelve a escanearlo después.'}
      </div>
      <div className="mfoot">
        <button onClick={alCerrar}>
          <kbd>Esc</kbd>No vender
        </button>
        <button className="pri" onClick={alConfirmar}>
          <kbd>F10</kbd>Es mayor de 18
        </button>
      </div>
    </Modal>
  );
}

function Cantidad({ linea, alCerrar, alGuardar }: { linea: Linea; alCerrar: () => void; alGuardar: (n: number) => void }) {
  const [v, setV] = useState(String(linea.cantidad));
  const [error, setError] = useState('');
  const guardar = () => {
    const n = Number(v.replace(',', '.'));
    if (!(n >= 0) || (!linea.p.pesable && !Number.isInteger(n)))
      return setError(linea.p.pesable ? 'Ingresa los kilos, por ejemplo 0,5' : 'Ingresa un número entero');
    alGuardar(n);
  };
  return (
    <Modal titulo="Cambiar cantidad" alCerrar={alCerrar}>
      <p>{linea.p.nombre}</p>
      <label htmlFor="cant">{linea.p.pesable ? 'Kilos' : 'Unidades'} (0 quita la línea)</label>
      <input
        id="cant"
        autoFocus
        inputMode="decimal"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void guardar();
          }
        }}
      />
      <div className="err">{error}</div>
      <div className="mfoot">
        <button onClick={alCerrar}>Cancelar</button>
        <button className="pri" onClick={guardar}>
          Guardar
        </button>
      </div>
    </Modal>
  );
}

function Cobrar({
  lineas,
  total,
  alcohol,
  alCerrar,
  alTerminar,
}: {
  lineas: Linea[];
  total: number;
  alcohol: boolean;
  alCerrar: () => void;
  alTerminar: (v: TVenta) => void;
}) {
  const avisar = useAvisos();
  const [medio, setMedio] = useState<MedioPago>('efectivo');
  const aCobrar = medio === 'efectivo' ? redondearEfectivo(total) : total;
  const [recibido, setRecibido] = useState('');
  const [enviando, setEnviando] = useState(false);
  const monto = recibido ? Number(recibido.replace(/\D/g, '')) : aCobrar;
  const vuelto = monto - aCobrar;
  const billetes = [
    ...new Set([aCobrar, Math.ceil(aCobrar / 1000) * 1000, Math.ceil(aCobrar / 5000) * 5000, Math.ceil(aCobrar / 10000) * 10000, 20000]),
  ]
    .filter((b) => b >= aCobrar)
    .slice(0, 5);

  const confirmar = async () => {
    if (enviando) return;
    if (medio === 'efectivo' && vuelto < 0) return avisar('El monto recibido es menor que el total', true);
    setEnviando(true);
    try {
      const v = await api.post<TVenta>('/ventas', {
        lineas: lineas.map((l) => ({ producto_id: l.p.id, cantidad: l.cantidad })),
        medio_pago: medio,
        recibido: medio === 'efectivo' ? monto : undefined,
        alcohol_confirmado: alcohol,
      });
      alTerminar(v);
    } catch (e) {
      avisar(e instanceof ErrorApi ? e.message : 'No se pudo registrar la venta', true);
      setEnviando(false);
    }
  };

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const m = ({ F5: 'efectivo', F6: 'debito', F7: 'credito' } as const)[e.key as 'F5'];
      if (m) {
        e.preventDefault();
        setMedio(m);
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, []);

  return (
    <Modal titulo="Cobrar" alCerrar={alCerrar}>
      <div className="seg" role="group" aria-label="Medio de pago">
        {(['efectivo', 'debito', 'credito'] as const).map((m, i) => (
          <button key={m} aria-pressed={medio === m} onClick={() => setMedio(m)}>
            <kbd>F{5 + i}</kbd>
            {MEDIOS[m]}
          </button>
        ))}
      </div>
      <div className="due">
        <div>
          <small>Total a cobrar</small>
          <b className="num">{pesos(aCobrar)}</b>
        </div>
        {medio === 'efectivo' && aCobrar !== total && (
          <div className="redondeo">
            Total {pesos(total)}
            <br />
            Redondeo Ley 20.956: {pesos(aCobrar - total)}
          </div>
        )}
      </div>
      {medio === 'efectivo' ? (
        <>
          <label htmlFor="rec">Recibido</label>
          <input
            id="rec"
            autoFocus
            inputMode="numeric"
            placeholder={pesos(aCobrar)}
            value={recibido}
            onChange={(e) => setRecibido(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void confirmar();
              }
            }}
          />
          <div className="quick">
            {billetes.map((b) => (
              <button key={b} onClick={() => setRecibido(String(b))}>
                {pesos(b)}
              </button>
            ))}
          </div>
          <div className={`change num${vuelto < 0 ? ' warn' : ''}`}>
            <span>{vuelto < 0 ? 'Faltan' : 'Vuelto'}</span>
            <b>{pesos(Math.abs(vuelto))}</b>
          </div>
        </>
      ) : (
        <p className="change" style={{ display: 'block' }}>
          Pasa la tarjeta por el terminal de pago. En modo demostración el pago se aprueba solo.
        </p>
      )}
      <div className="mfoot">
        <button onClick={alCerrar}>Volver</button>
        <button className="pri" autoFocus={medio !== 'efectivo'} disabled={enviando} onClick={confirmar}>
          {enviando ? 'Procesando…' : 'Confirmar pago'}
        </button>
      </div>
    </Modal>
  );
}
