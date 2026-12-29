import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Caja } from '../src/vistas/Caja.tsx';
import { contexto, Falla, mostrar, simularApi } from './ayuda.tsx';

const cierre = {
  id: 1,
  caja: 'caja-1',
  abierto_en: '2026-12-01T12:00:00Z',
  cerrado_en: '2026-12-01T23:00:00Z',
  abierto_por: 'Camila Rojas',
  cerrado_por: 'Jorge Soto',
  fondo_inicial: 50000,
  efectivo_esperado: 80000,
  efectivo_contado: 79500,
  diferencia: -500,
  total_vendido: 120000,
};

it('abre la caja con el fondo escrito con puntos y va a la venta', async () => {
  const api = simularApi({ 'GET /caja/cierres': [], 'POST /caja/abrir': {} });
  const ctx = contexto({ turno: null });
  const { usuario } = mostrar(<Caja ctx={ctx} />);
  await usuario.type(screen.getByLabelText('Fondo inicial'), '$50.000{Enter}');
  expect(await screen.findByText('Caja abierta')).toBeInTheDocument();
  expect(api.enviado('POST /caja/abrir')).toEqual([{ fondo_inicial: 50000 }]);
  expect(ctx.ir).toHaveBeenCalledWith('venta');
});

it('muestra el faltante antes de cerrar y lo informa al cerrar', async () => {
  const api = simularApi({ 'GET /caja/cierres': [cierre], 'POST /caja/cerrar': { diferencia: -2000 } });
  const { usuario } = mostrar(<Caja ctx={contexto()} />);
  expect(await screen.findByText('Jorge Soto')).toBeInTheDocument();

  await usuario.click(screen.getByRole('button', { name: 'Cerrar caja' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Cuenta el efectivo');

  await usuario.type(screen.getByLabelText('Efectivo contado'), '60000');
  expect(screen.getByText('Faltante')).toBeInTheDocument();
  await usuario.click(screen.getByRole('button', { name: 'Cerrar caja' }));
  expect(await screen.findByText('Caja cerrada con faltante de $2.000')).toBeInTheDocument();
  expect(api.enviado('POST /caja/cerrar')).toEqual([{ efectivo_contado: 60000 }]);
});

it('muestra el error del servidor', async () => {
  simularApi({ 'GET /caja/cierres': [], 'POST /caja/abrir': new Falla(409, 'La caja ya está abierta') });
  const { usuario } = mostrar(<Caja ctx={contexto({ turno: null })} />);
  await usuario.click(screen.getByRole('button', { name: 'Abrir caja' }));
  expect(await screen.findByText('La caja ya está abierta')).toBeInTheDocument();
});
