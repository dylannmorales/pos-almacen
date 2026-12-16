import type { FastifyPluginAsync } from 'fastify';

export const rutasEmpresa: FastifyPluginAsync = async (app) => {
  // Datos para imprimir la boleta y para saber si los servicios son reales o simulados.
  app.get('/', { preHandler: app.requerirSesion }, async () => {
    const { rows } = await app.pool.query('SELECT razon_social, rut, giro, direccion, comuna FROM empresa WHERE id = 1');
    return {
      ...rows[0],
      boleta: { proveedor: app.emisor.nombre, valida_ante_sii: app.emisor.validaAnteSii },
      pagos: { proveedor: app.procesadorPagos.nombre },
    };
  });
};
