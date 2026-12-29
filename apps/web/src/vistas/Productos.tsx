import { useState } from 'react';
import { api, ErrorApi, type Producto } from '../api.ts';
import type { Contexto } from '../App.tsx';
import { cantidad, colorCategoria, pesos } from '../formato.ts';
import { Icono } from '../componentes/Icono.tsx';
import { Modal } from '../componentes/Modal.tsx';
import { useAvisos } from '../componentes/Avisos.tsx';

type Ventana = { tipo: 'editar'; p: Producto | null } | { tipo: 'stock'; p: Producto } | null;

export function Productos({ ctx }: { ctx: Contexto }) {
  const [q, setQ] = useState('');
  const [bajo, setBajo] = useState(false);
  const [ventana, setVentana] = useState<Ventana>(null);
  const esAdmin = ctx.usuario.rol === 'admin';
  const t = q.trim().toLowerCase();
  const lista = ctx.productos.filter(
    (p) =>
      (!bajo || p.stock_bajo) &&
      (!t || p.nombre.toLowerCase().includes(t) || p.codigo.includes(t) || p.categoria.toLowerCase().includes(t)),
  );

  const bajos = ctx.productos.filter((p) => p.stock_bajo).length;
  return (
    <main>
      <div className="head">
        <div className="titulo">
          <h1>Productos</h1>
          <p>
            {ctx.productos.length} productos activos · {bajos} con stock bajo
          </p>
        </div>
        <div className="buscador">
          <Icono nombre="buscar" tam={18} />
          <input type="search" placeholder="Buscar producto o código" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="check">
          <input type="checkbox" checked={bajo} onChange={(e) => setBajo(e.target.checked)} /> Solo stock bajo
        </label>
        {esAdmin && (
          <button className="pri" onClick={() => setVentana({ tipo: 'editar', p: null })}>
            Nuevo producto
          </button>
        )}
      </div>
      <div className="panel tabla scroll">
        <table>
          <thead>
            <tr>
              <th>Producto</th>
              <th>Código</th>
              <th>Categoría</th>
              <th className="r">Precio</th>
              <th className="r">Stock</th>
              <th className="r">Mínimo</th>
              {esAdmin && <th></th>}
            </tr>
          </thead>
          <tbody>
            {lista.map((p) => (
              <tr key={p.id}>
                <td>
                  <b>{p.nombre}</b>
                  {p.es_alcohol && <span className="tag">18+</span>}
                  {p.pesable && <span className="tag gris">por kg</span>}
                </td>
                <td className="num mut">{p.codigo}</td>
                <td>
                  <span className="chip" style={{ color: colorCategoria(p.categoria) }}>
                    <i />
                    {p.categoria}
                  </span>
                </td>
                <td className="r num">
                  <b>{pesos(p.precio)}</b>
                </td>
                <td className="r num">
                  <span className={`chip ${p.stock_bajo ? 'bad' : 'ok'}`}>
                    {cantidad(p.stock)}
                    {p.pesable ? ' kg' : ''}
                  </span>
                </td>
                <td className="r num mut">{cantidad(p.stock_minimo)}</td>
                {esAdmin && (
                  <td className="r">
                    <div className="acciones">
                      <button onClick={() => setVentana({ tipo: 'stock', p })}>Stock</button>
                      <button onClick={() => setVentana({ tipo: 'editar', p })}>Editar</button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!lista.length && <p className="empty">Sin productos</p>}
      </div>
      {ventana?.tipo === 'editar' && (
        <Editar
          p={ventana.p}
          alCerrar={() => setVentana(null)}
          alGuardar={async () => {
            setVentana(null);
            await ctx.recargarProductos();
          }}
        />
      )}
      {ventana?.tipo === 'stock' && (
        <Stock
          p={ventana.p}
          alCerrar={() => setVentana(null)}
          alGuardar={async () => {
            setVentana(null);
            await ctx.recargarProductos();
          }}
        />
      )}
    </main>
  );
}

function Editar({ p, alCerrar, alGuardar }: { p: Producto | null; alCerrar: () => void; alGuardar: () => void }) {
  const avisar = useAvisos();
  const [f, setF] = useState({
    codigo: p?.codigo ?? '',
    nombre: p?.nombre ?? '',
    categoria: p?.categoria ?? 'Abarrotes',
    precio: String(p?.precio ?? ''),
    stock_minimo: String(p?.stock_minimo ?? 0),
    stock_inicial: '0',
    pesable: p?.pesable ?? false,
    es_alcohol: p?.es_alcohol ?? false,
  });
  const [error, setError] = useState('');
  const campo = (k: keyof typeof f) => ({
    value: String(f[k]),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }),
  });

  const guardar = async () => {
    const datos = {
      nombre: f.nombre,
      categoria: f.categoria,
      precio: Number(f.precio),
      stock_minimo: Number(f.stock_minimo.replace(',', '.')),
      pesable: f.pesable,
      es_alcohol: f.es_alcohol,
    };
    try {
      if (p) await api.patch(`/productos/${p.id}`, datos);
      else await api.post('/productos', { ...datos, codigo: f.codigo, stock_inicial: Number(f.stock_inicial.replace(',', '.')) });
      avisar(p ? 'Producto actualizado' : 'Producto creado');
      alGuardar();
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo guardar');
    }
  };

  return (
    <Modal titulo={p ? 'Editar producto' : 'Nuevo producto'} alCerrar={alCerrar}>
      <div className="form">
        <div>
          <label htmlFor="c">Código de barras</label>
          <input id="c" {...campo('codigo')} disabled={!!p} autoFocus={!p} />
        </div>
        <div>
          <label htmlFor="cat">Categoría</label>
          <input id="cat" {...campo('categoria')} />
        </div>
        <div className="full">
          <label htmlFor="n">Nombre</label>
          <input id="n" {...campo('nombre')} autoFocus={!!p} />
        </div>
        <div>
          <label htmlFor="pr">Precio con IVA</label>
          <input id="pr" inputMode="numeric" {...campo('precio')} />
        </div>
        <div>
          <label htmlFor="mi">Stock mínimo</label>
          <input id="mi" inputMode="decimal" {...campo('stock_minimo')} />
        </div>
        {!p && (
          <div>
            <label htmlFor="si">Stock inicial</label>
            <input id="si" inputMode="decimal" {...campo('stock_inicial')} />
          </div>
        )}
        <label className="check">
          <input type="checkbox" checked={f.pesable} onChange={(e) => setF({ ...f, pesable: e.target.checked })} /> Se vende por kilo
        </label>
        <label className="check">
          <input type="checkbox" checked={f.es_alcohol} onChange={(e) => setF({ ...f, es_alcohol: e.target.checked })} /> Bebida alcohólica
          (18+)
        </label>
      </div>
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

function Stock({ p, alCerrar, alGuardar }: { p: Producto; alCerrar: () => void; alGuardar: () => void }) {
  const avisar = useAvisos();
  const [tipo, setTipo] = useState<'ingreso' | 'ajuste'>('ingreso');
  const [cant, setCant] = useState('');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const guardar = async () => {
    try {
      await api.post(`/productos/${p.id}/stock`, { tipo, cantidad: Number(cant.replace(',', '.')), motivo: motivo || undefined });
      avisar('Stock actualizado');
      alGuardar();
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo guardar');
    }
  };
  return (
    <Modal titulo="Stock" alCerrar={alCerrar}>
      <p>
        {p.nombre} · stock actual <b>{cantidad(p.stock)}</b>
      </p>
      <div className="seg" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <button aria-pressed={tipo === 'ingreso'} onClick={() => setTipo('ingreso')}>
          Ingreso de mercadería
        </button>
        <button aria-pressed={tipo === 'ajuste'} onClick={() => setTipo('ajuste')}>
          Ajuste (merma, conteo)
        </button>
      </div>
      <div className="form">
        <div>
          <label htmlFor="sc">{tipo === 'ingreso' ? 'Cantidad que llegó' : 'Cantidad (negativa para descontar)'}</label>
          <input id="sc" autoFocus inputMode="decimal" value={cant} onChange={(e) => setCant(e.target.value)} />
        </div>
        <div>
          <label htmlFor="sm">Motivo{tipo === 'ajuste' ? '' : ' (opcional)'}</label>
          <input
            id="sm"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder={tipo === 'ajuste' ? 'Vencido, roto, conteo…' : 'Factura del proveedor'}
          />
        </div>
      </div>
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
