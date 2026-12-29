import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import { admin, cajera, empresa, Falla, mostrar, productos, simularApi, turno } from './ayuda.tsx';

const sinSesion = new Falla(401, 'Debes iniciar sesión', 'no_autenticado');
const datos = { 'GET /empresa': empresa, 'GET /caja/actual': { turno }, 'GET /productos': productos };

describe('sesión', () => {
  it('sin sesión pide usuario y contraseña, y al entrar muestra la venta', async () => {
    let entro = false;
    const api = simularApi({
      ...datos,
      'GET /auth/yo': () => (entro ? cajera : sinSesion),
      'POST /auth/login': () => ((entro = true), cajera),
    });
    const { usuario } = mostrar(<App />);
    await usuario.type(await screen.findByLabelText('Usuario'), 'camila');
    await usuario.type(screen.getByLabelText('Contraseña'), 'clave-secreta{Enter}');
    // Listo para escanear sin tocar el mouse.
    await waitFor(() => expect(screen.getByLabelText('Código de barras')).toHaveFocus());
    expect(api.enviado('POST /auth/login')).toEqual([{ usuario: 'camila', password: 'clave-secreta' }]);
  });

  it('con una clave mala muestra el error y borra la clave escrita', async () => {
    simularApi({ 'GET /auth/yo': sinSesion, 'POST /auth/login': new Falla(401, 'Usuario o contraseña incorrectos', 'credenciales') });
    const { usuario } = mostrar(<App />);
    await usuario.type(await screen.findByLabelText('Usuario'), 'camila');
    await usuario.type(screen.getByLabelText('Contraseña'), 'mala{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Usuario o contraseña incorrectos');
    expect(screen.getByLabelText('Contraseña')).toHaveValue('');
  });

  it('cerrar sesión vuelve al inicio', async () => {
    simularApi({ ...datos, 'GET /auth/yo': cajera, 'POST /auth/logout': { ok: true } });
    const { usuario } = mostrar(<App />);
    await usuario.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
  });

  it('si el servidor no responde al salir, avisa y no finge que se cerró', async () => {
    simularApi({
      ...datos,
      'GET /auth/yo': cajera,
      'POST /auth/logout': () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const { usuario } = mostrar(<App />);
    await usuario.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    expect(await screen.findByText(/No se pudo cerrar la sesión/)).toBeInTheDocument();
    expect(screen.getByLabelText('Código de barras')).toBeInTheDocument();
  });

  it('si la sesión expira a mitad de uso, vuelve al inicio', async () => {
    let expirada = false;
    simularApi({ ...datos, 'GET /auth/yo': cajera, 'GET /ventas/ultima': () => (expirada ? sinSesion : null) });
    const { usuario } = mostrar(<App />);
    await screen.findByLabelText('Código de barras');
    expirada = true;
    await usuario.keyboard('{F9}');
    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
  });
});

describe('secciones según el rol', () => {
  const secciones = () => screen.getAllByRole('link').map((a) => a.textContent);

  it('la cajera no ve reportes ni usuarios, ni siquiera por la dirección', async () => {
    location.hash = '#reportes';
    simularApi({ ...datos, 'GET /auth/yo': cajera });
    mostrar(<App />);
    expect(await screen.findByLabelText('Código de barras')).toBeInTheDocument();
    expect(secciones().join()).not.toMatch(/Reportes|Usuarios/);
  });

  it('el administrador navega entre secciones', async () => {
    simularApi({ ...datos, 'GET /auth/yo': admin });
    const { usuario } = mostrar(<App />);
    await usuario.click(await screen.findByRole('link', { name: /^Productos/ }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Productos' })).toBeInTheDocument());
    expect(screen.getByText('1 productos con stock bajo')).toBeInTheDocument();
    expect(secciones().join()).toMatch(/Reportes.*Usuarios/);
  });
});
