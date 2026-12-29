import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Productos } from '../src/vistas/Productos.tsx';
import { Reportes } from '../src/vistas/Reportes.tsx';
import { Usuarios } from '../src/vistas/Usuarios.tsx';
import { admin, contexto, Falla, leche, mostrar, simularApi, venta } from './ayuda.tsx';

const fila = (texto: string) => within(screen.getByText(texto).closest('tr')!);

describe('productos', () => {
  it('busca y filtra por stock bajo; la cajera no puede editar', async () => {
    const { usuario } = mostrar(<Productos ctx={contexto()} />);
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
    await usuario.click(screen.getByLabelText('Solo stock bajo'));
    expect(screen.getAllByRole('row')).toHaveLength(2);
    await usuario.type(screen.getByRole('searchbox'), 'leche');
    expect(screen.getByText('Sin productos')).toBeInTheDocument();
  });

  it('crea un producto y muestra por qué no se pudo', async () => {
    let intento = 0;
    const api = simularApi({ 'POST /productos': () => (intento++ ? {} : new Falla(409, 'Ya existe un registro con ese valor')) });
    const ctx = contexto({ usuario: admin });
    const { usuario } = mostrar(<Productos ctx={ctx} />);
    await usuario.click(screen.getByRole('button', { name: 'Nuevo producto' }));
    await usuario.type(screen.getByLabelText('Código de barras'), 'QUESO');
    await usuario.type(screen.getByLabelText('Nombre'), 'Queso');
    await usuario.type(screen.getByLabelText('Precio con IVA'), '11990');
    await usuario.clear(screen.getByLabelText('Stock inicial'));
    await usuario.type(screen.getByLabelText('Stock inicial'), '4,2');
    await usuario.click(screen.getByLabelText('Se vende por kilo'));
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Ya existe un registro con ese valor')).toBeInTheDocument();
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Producto creado')).toBeInTheDocument();
    expect(api.enviado('POST /productos')[1]).toMatchObject({ codigo: 'QUESO', precio: 11990, stock_inicial: 4.2, pesable: true });
    expect(ctx.recargarProductos).toHaveBeenCalled();
  });

  it('edita el precio y ajusta el stock', async () => {
    const api = simularApi({ 'PATCH /productos/1': {}, 'POST /productos/1/stock': {} });
    const { usuario } = mostrar(<Productos ctx={contexto({ usuario: admin })} />);
    await usuario.click(fila(leche.nombre).getByRole('button', { name: 'Editar' }));
    await usuario.clear(screen.getByLabelText('Precio con IVA'));
    await usuario.type(screen.getByLabelText('Precio con IVA'), '1190');
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Producto actualizado')).toBeInTheDocument();
    expect(api.enviado('PATCH /productos/1')).toMatchObject([{ precio: 1190 }]);

    await usuario.click(fila(leche.nombre).getByRole('button', { name: 'Stock' }));
    await usuario.click(screen.getByRole('button', { name: /Ajuste/ }));
    await usuario.type(screen.getByLabelText(/negativa para descontar/), '-2');
    await usuario.type(screen.getByLabelText('Motivo'), 'Vencido');
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Stock actualizado')).toBeInTheDocument();
    expect(api.enviado('POST /productos/1/stock')).toEqual([{ tipo: 'ajuste', cantidad: -2, motivo: 'Vencido' }]);
  });
});

describe('usuarios', () => {
  const lista = [
    { id: 1, usuario: 'jorge', nombre: 'Jorge Soto', rol: 'admin', activo: true, bloqueado: false },
    { id: 2, usuario: 'camila', nombre: 'Camila Rojas', rol: 'cajero', activo: true, bloqueado: true },
  ];

  it('no ofrece desactivarse a uno mismo, y desactiva a otro', async () => {
    const api = simularApi({ 'GET /usuarios': lista, 'PATCH /usuarios/2': {} });
    const { usuario } = mostrar(<Usuarios ctx={contexto({ usuario: admin })} />);
    expect(await screen.findByText('Bloqueado')).toBeInTheDocument();
    expect(fila('Jorge Soto').queryByRole('button')).not.toBeInTheDocument();
    await usuario.click(fila('Camila Rojas').getByRole('button', { name: 'Desactivar' }));
    expect(api.enviado('PATCH /usuarios/2')).toEqual([{ activo: false }]);
  });

  it('crea un usuario y restablece una contraseña', async () => {
    const api = simularApi({ 'GET /usuarios': lista, 'POST /usuarios': {}, 'POST /usuarios/2/contrasena': { ok: true } });
    const { usuario } = mostrar(<Usuarios ctx={contexto({ usuario: admin })} />);
    await screen.findByText('Camila Rojas');
    await usuario.click(screen.getByRole('button', { name: 'Nuevo usuario' }));
    await usuario.type(screen.getByLabelText('Nombre'), 'Diego');
    await usuario.type(screen.getByLabelText('Usuario'), 'diego');
    await usuario.type(screen.getByLabelText(/Contraseña/), 'clave-larga-1');
    await usuario.click(screen.getByRole('button', { name: 'Crear' }));
    expect(await screen.findByText('Usuario creado')).toBeInTheDocument();
    expect(api.enviado('POST /usuarios')).toEqual([{ usuario: 'diego', nombre: 'Diego', rol: 'cajero', password: 'clave-larga-1' }]);

    await usuario.click(fila('Camila Rojas').getByRole('button', { name: 'Cambiar contraseña' }));
    await usuario.type(screen.getByLabelText(/Contraseña/), 'otra-clave-22');
    await usuario.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Contraseña restablecida')).toBeInTheDocument();
  });
});

describe('reportes', () => {
  const dia = {
    ventas: 2,
    total: 12000,
    iva: 1916,
    anuladas: 0,
    ticket_promedio: 6000,
    por_medio: [{ medio_pago: 'efectivo', ventas: 2, total: 12000 }],
    mas_vendidos: [{ nombre: 'Leche', cantidad: 3, total: 3279 }],
    por_hora: [{ hora: 11, total: 12000 }],
  };
  const boleta = {
    id: 90,
    folio: 15,
    creado_en: venta.creado_en,
    medio_pago: 'debito',
    a_cobrar: 2190,
    estado: 'emitida',
    cajero: 'Camila Rojas',
    items: 1,
  };
  const bitacora = [
    { id: 1, creado_en: venta.creado_en, usuario: 'Camila Rojas', accion: 'venta', detalle: { folio: 15, total: 2190, alcohol_18: true } },
    { id: 2, creado_en: venta.creado_en, usuario: null, accion: 'login_fallido', detalle: {} },
  ];
  const rutas = { 'GET /reportes/dia': dia, 'GET /ventas': [boleta], 'GET /bitacora': bitacora };

  it('resume el día, compara con ayer y muestra la bitácora', async () => {
    const api = simularApi(rutas);
    mostrar(<Reportes ctx={contexto({ usuario: admin })} />);
    expect(await screen.findByText('Efectivo · 2 ventas')).toBeInTheDocument();
    expect(screen.getByText('La hora más fuerte fue a las 11:00 con $12.000')).toBeInTheDocument();
    expect(screen.getAllByText('0% vs. ayer')).toHaveLength(3);
    expect(screen.getByText(/Venta: boleta 15, \$2\.190, confirmó 18\+/)).toBeInTheDocument();
    expect(api.llamadas.some((l) => /reportes\/dia\?fecha=\d{4}-\d{2}-\d{2}$/.test(l.url))).toBe(true);
  });

  it('anula una boleta con motivo y avisa si falta devolver la plata', async () => {
    const api = simularApi({
      ...rutas,
      'POST /ventas/90/anular': {
        ...venta,
        medio_pago: 'debito',
        nota_credito_folio: 3,
        monto_devuelto: 2190,
        reembolso_estado: 'pendiente',
      },
    });
    const ctx = contexto({ usuario: admin });
    const { usuario } = mostrar(<Reportes ctx={ctx} />);
    await usuario.click(await screen.findByRole('button', { name: 'Anular' }));
    await usuario.type(screen.getByLabelText('Motivo'), 'Cobro duplicado{Enter}');
    expect(await screen.findByText(/Nota de crédito 3 emitida. Falta devolver \$2\.190 al cliente por Débito/)).toBeInTheDocument();
    expect(api.enviado('POST /ventas/90/anular')).toEqual([{ motivo: 'Cobro duplicado' }]);
    expect(ctx.recargarTurno).toHaveBeenCalled();
  });

  it('abre una boleta, y si falla lo dice', async () => {
    let falla = true;
    simularApi({ ...rutas, 'GET /ventas/90': () => (falla ? new Falla(500, 'Error interno del servidor') : venta) });
    const { usuario } = mostrar(<Reportes ctx={contexto({ usuario: admin })} />);
    await usuario.click(await screen.findByRole('button', { name: 'Ver' }));
    expect(await screen.findByText('Error interno del servidor')).toBeInTheDocument();
    falla = false;
    await usuario.click(screen.getByRole('button', { name: 'Ver' }));
    expect(await screen.findByRole('dialog', { name: 'Boleta n.º 15' })).toHaveTextContent('ALMACÉN DE PRUEBA');
  });
});
