import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Contexto } from '../src/App.tsx';
import { Venta } from '../src/vistas/Venta.tsx';
import { aceite, contexto, Falla, leche, mostrar, simularApi, venta } from './ayuda.tsx';

function abrir(ctx: Contexto = contexto()) {
  const r = mostrar(<Venta ctx={ctx} />);
  /** Como el lector: escribe el código de golpe y termina con Enter. */
  const escanear = async (codigo: string) => {
    await r.usuario.type(screen.getByLabelText('Código de barras'), `${codigo}{Enter}`);
  };
  const filas = () => screen.queryAllByRole('row').slice(1);
  return { ...r, ctx, escanear, filas };
}

describe('escaneo', () => {
  it('agrega el producto y junta las unidades repetidas en una línea', async () => {
    const { escanear, filas } = abrir();
    await escanear(leche.codigo);
    await escanear(leche.codigo);
    expect(filas()).toHaveLength(1);
    expect(filas()[0]).toHaveTextContent('Leche entera 1 L2$1.093$2.186');
  });

  it('acepta "3*código" y kilos con coma', async () => {
    const { escanear, filas } = abrir();
    await escanear(`3*${leche.codigo}`);
    await escanear('0,75*PAN-KG');
    expect(filas()[0]).toHaveTextContent('$3.279');
    expect(filas()[1]).toHaveTextContent('0,75 kg');
    expect(filas()[1]).toHaveTextContent('$1.793');
  });

  it('avisa cuando el código está mal leído, y cuando está bien pero no existe', async () => {
    const { escanear, filas } = abrir();
    await escanear('7801610001197');
    expect(await screen.findByText(/vuelve a escanear/)).toBeInTheDocument();
    await escanear('7800000000009');
    expect(await screen.findByText(/No hay un producto con el código/)).toBeInTheDocument();
    expect(filas()).toHaveLength(0);
  });

  it('no deja vender fracciones de un producto por unidad', async () => {
    const { escanear, filas } = abrir();
    await escanear(`1,5*${leche.codigo}`);
    expect(await screen.findByText('Leche entera 1 L se vende por unidad')).toBeInTheDocument();
    expect(filas()).toHaveLength(0);
  });

  it('un texto abre la búsqueda y Enter agrega el resultado', async () => {
    const { escanear, filas, usuario } = abrir();
    await escanear('aceite vegetal');
    expect(screen.getByRole('dialog', { name: 'Buscar producto' })).toBeInTheDocument();
    await usuario.keyboard('{Enter}');
    expect(filas()[0]).toHaveTextContent(aceite.nombre);
  });
});

describe('alcohol', () => {
  it('pide confirmar la edad una vez por venta', async () => {
    const { escanear, filas, usuario } = abrir();
    await escanear('CERV');
    expect(screen.getByRole('dialog', { name: 'Venta de alcohol' })).toBeInTheDocument();
    expect(filas()).toHaveLength(0);
    await usuario.click(screen.getByRole('button', { name: /Es mayor de 18/ }));
    await escanear('CERV');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(filas()[0]).toHaveTextContent('$2.580');
  });

  it('devuelve el foco al lector en el mismo instante en que se cierra la ventana', async () => {
    const { escanear } = abrir();
    await escanear('CERV');
    // fireEvent no espera nada: si el foco volviera un momento después, el lector perdería dígitos.
    fireEvent.click(screen.getByRole('button', { name: /Es mayor de 18/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Código de barras')).toHaveFocus();
  });

  it('un escaneo con la ventana abierta no confirma la edad, aunque el botón esté elegido', async () => {
    const { escanear, filas, usuario } = abrir();
    await escanear('CERV');
    expect(screen.getByRole('alert')).toBeEmptyDOMElement();
    // Un lector configurado con doble Enter, y luego otro producto.
    await usuario.keyboard('{Enter}');
    await usuario.keyboard(`${leche.codigo}{Enter}`);
    expect(screen.getByRole('alert')).toHaveTextContent('vuelve a escanearlo después');
    screen.getByRole('button', { name: /Es mayor de 18/ }).focus();
    await usuario.keyboard(`${leche.codigo}{Enter}`);
    expect(screen.getByRole('dialog', { name: 'Venta de alcohol' })).toBeInTheDocument();
    expect(filas()).toHaveLength(0);
  });

  it('se confirma con F10, o con Tab y Enter', async () => {
    const { escanear, filas, usuario } = abrir();
    await escanear('CERV');
    await usuario.keyboard('{F10}');
    expect(filas()).toHaveLength(1);
    await usuario.keyboard('{F8}');
    await escanear('CERV');
    await usuario.tab();
    await usuario.tab();
    await usuario.keyboard('{Enter}');
    expect(filas()).toHaveLength(1);
  });

  it('al elegir alcohol desde la búsqueda, la ventana queda activa y Enter no la confirma', async () => {
    const { filas, usuario } = abrir();
    await usuario.keyboard('{F3}cerveza{Enter}');
    expect(screen.getByRole('dialog', { name: 'Venta de alcohol' })).toHaveFocus();
    await usuario.keyboard('{Enter}');
    expect(filas()).toHaveLength(0);
  });

  it('"No vender" no agrega nada', async () => {
    const { escanear, filas, usuario } = abrir();
    await escanear('CERV');
    await usuario.click(screen.getByRole('button', { name: /No vender/ }));
    expect(filas()).toHaveLength(0);
  });
});

describe('teclas', () => {
  it('F4 cambia la cantidad y F7 anula la línea', async () => {
    const { escanear, filas, usuario } = abrir();
    await escanear(leche.codigo);
    await usuario.keyboard('{F4}');
    const campo = screen.getByLabelText(/Unidades/);
    await usuario.clear(campo);
    await usuario.type(campo, '2,5{Enter}');
    expect(screen.getByText('Ingresa un número entero')).toBeInTheDocument();
    await usuario.clear(campo);
    await usuario.type(campo, '4{Enter}');
    expect(filas()[0]).toHaveTextContent('$4.372');
    await usuario.keyboard('{F7}');
    expect(filas()).toHaveLength(0);
  });

  it('F6 deja la venta en espera y la recupera', async () => {
    const { escanear, filas, usuario } = abrir();
    await escanear(leche.codigo);
    await usuario.keyboard('{F6}');
    expect(filas()).toHaveLength(0);
    await usuario.keyboard('{F6}');
    expect(filas()).toHaveLength(1);
  });

  it('F8 cancela y F2 sin productos solo avisa', async () => {
    const { escanear, filas, usuario } = abrir();
    await escanear(leche.codigo);
    await usuario.keyboard('{F8}');
    expect(filas()).toHaveLength(0);
    await usuario.keyboard('{F2}');
    expect(await screen.findByText('No hay productos en la venta')).toBeInTheDocument();
  });

  it('las flechas eligen la línea y + y - cambian su cantidad', async () => {
    const { escanear, filas, usuario } = abrir();
    await escanear(leche.codigo);
    await escanear('ACEITE');
    await usuario.keyboard('{ArrowUp}++-');
    expect(filas()[0]).toHaveTextContent('Leche entera 1 L2');
    expect(filas()[1]).toHaveTextContent('Aceite vegetal 1 L1');
  });

  it('F9 vuelve a mostrar la última boleta', async () => {
    simularApi({ 'GET /ventas/ultima': venta });
    const { usuario } = abrir();
    await usuario.keyboard('{F9}');
    expect(await screen.findByRole('dialog', { name: 'Boleta n.º 15' })).toHaveTextContent('NO VÁLIDO COMO BOLETA');
  });

  it('F5 muestra el precio sin agregar el producto, y F1 los atajos', async () => {
    const { filas, usuario } = abrir();
    await usuario.keyboard('{F5}');
    await usuario.type(screen.getByPlaceholderText('Nombre, categoría o código'), 'leche{Enter}');
    expect(screen.getByRole('dialog', { name: 'Consultar precio' })).toHaveTextContent('$1.093');
    await usuario.keyboard('{Escape}{F1}');
    expect(screen.getByRole('dialog', { name: 'Atajos de teclado' })).toBeInTheDocument();
    await usuario.keyboard('{Escape}');
    expect(filas()).toHaveLength(0);
  });
});

describe('cobro', () => {
  it('en efectivo redondea, calcula el vuelto y envía solo ids y cantidades', async () => {
    const api = simularApi({ 'POST /ventas': venta });
    const { ctx, escanear, filas, usuario } = abrir();
    await escanear(`2*${leche.codigo}`);
    await usuario.keyboard('{F2}');
    const dialogo = screen.getByRole('dialog', { name: 'Cobrar' });
    expect(dialogo).toHaveTextContent('Total a cobrar$2.190');
    expect(dialogo).toHaveTextContent('Redondeo Ley 20.956: $4');
    await usuario.type(within(dialogo).getByLabelText('Recibido'), '5000');
    expect(dialogo).toHaveTextContent('Vuelto$2.810');
    await usuario.keyboard('{Enter}');

    expect(await screen.findByRole('dialog', { name: 'Venta registrada' })).toHaveTextContent('Boleta n.º 15');
    // El precio no viaja: lo pone el servidor desde la base.
    expect(api.enviado('POST /ventas')).toEqual([
      { lineas: [{ producto_id: 1, cantidad: 2 }], medio_pago: 'efectivo', recibido: 5000, alcohol_confirmado: false },
    ]);
    await waitFor(() => expect(ctx.recargarProductos).toHaveBeenCalled());
    await usuario.click(screen.getByRole('button', { name: 'Nueva venta' }));
    expect(filas()).toHaveLength(0);
  });

  it('no envía la venta si falta plata', async () => {
    const api = simularApi({ 'POST /ventas': venta });
    const { escanear, usuario } = abrir();
    await escanear(leche.codigo);
    await usuario.keyboard('{F2}500{Enter}');
    expect(screen.getByRole('dialog', { name: 'Cobrar' })).toHaveTextContent('Faltan$590');
    expect(await screen.findByText('El monto recibido es menor que el total')).toBeInTheDocument();
    expect(api.llamadas).toHaveLength(0);
  });

  it('con tarjeta cobra exacto, y si la rechazan la venta sigue en pantalla', async () => {
    const api = simularApi({ 'POST /ventas': new Falla(402, 'Tarjeta sin cupo', 'pago_rechazado') });
    const { escanear, filas, usuario } = abrir();
    await escanear(leche.codigo);
    await usuario.keyboard('{F2}{F6}');
    expect(screen.getByRole('dialog', { name: 'Cobrar' })).toHaveTextContent('Total a cobrar$1.093');
    await usuario.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    expect(await screen.findByText('Tarjeta sin cupo')).toBeInTheDocument();
    expect(api.enviado('POST /ventas')).toMatchObject([{ medio_pago: 'debito' }]);
    expect(filas()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Confirmar pago' })).toBeEnabled();
  });
});

it('con la caja cerrada no se puede vender', async () => {
  const { ctx, usuario } = abrir(contexto({ turno: null }));
  expect(screen.queryByLabelText('Código de barras')).not.toBeInTheDocument();
  await usuario.click(screen.getByRole('button', { name: 'Ir a abrir caja' }));
  expect(ctx.ir).toHaveBeenCalledWith('caja');
});
