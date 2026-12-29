import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance } from 'fastify';
import { crearDocumento } from './openapi.js';

export const RUTA_DOCS = '/api/docs';

/** Publica la documentación navegable en /api/docs, y el documento OpenAPI en /api/docs/json. */
export async function publicarDocumentacion(app: FastifyInstance): Promise<void> {
  type Documento = Extract<Parameters<typeof swagger>[1], { mode: 'static' }>['specification'];
  await app.register(swagger, { mode: 'static', specification: { document: crearDocumento() } as unknown as Documento });
  await app.register(swaggerUi, {
    routePrefix: RUTA_DOCS,
    theme: {
      title: 'API de POS Almacén',
      // Sin la barra de Fastify ni el botón Authorize: la sesión es una cookie que entrega el inicio de sesión.
      css: [{ filename: 'pos.css', content: '.swagger-ui .topbar, .swagger-ui .scheme-container { display: none }' }],
    },
    uiConfig: { docExpansion: 'list', defaultModelsExpandDepth: 0, tryItOutEnabled: true, validatorUrl: null },
  });
}
