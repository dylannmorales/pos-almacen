/** Arma el documento OpenAPI 3.1 a partir de la lista de endpoints y sus esquemas de Zod. */
import { z } from 'zod';
import { COOKIE_SESION } from '../app.js';
import { ENDPOINTS, ERRORES_ACCESO, GRUPOS, type Acceso, type Endpoint, type ErrorDocumentado } from './endpoints.js';
import { ErrorRespuesta } from './esquemas.js';

type Json = Record<string, unknown>;

export const QUIEN: Record<Acceso, string> = {
  publico: 'Cualquiera, sin sesión',
  sesion: 'Cajero o administrador',
  admin: 'Solo administrador',
};

export const erroresDe = (e: Endpoint): ErrorDocumentado[] => [...(e.errores ?? []), ...ERRORES_ACCESO[e.acceso]];

/** El cuerpo tal como lo manda el servidor. */
export const cuerpoError = ({ error, codigo, detalle }: ErrorDocumentado) => ({ error, codigo, ...(detalle ? { detalle } : {}) });

/** Convierte un esquema de Zod a JSON Schema; los que tienen nombre van a `componentes`. */
function aJsonSchema(esquema: z.ZodType, componentes: Json, io: 'input' | 'output'): Json {
  const {
    $schema: _,
    $defs,
    ...raiz
  } = z.toJSONSchema(esquema, {
    io,
    // Una fecha en la dirección es un texto; Zod no sabe decirlo por su cuenta.
    unrepresentable: 'any',
    override: ({ zodSchema, jsonSchema }) => {
      if (zodSchema._zod.def.type === 'date') Object.assign(jsonSchema, { type: 'string', format: 'date-time' });
      // Ruido para quien lee: el patrón repite el formato, y los límites son los de cualquier entero.
      if (jsonSchema.format) delete jsonSchema.pattern;
      if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
      if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER) delete jsonSchema.minimum;
      if (jsonSchema.additionalProperties === false) delete jsonSchema.additionalProperties;
    },
  }) as Json;
  const reubicar = (v: Json) => JSON.parse(JSON.stringify(v).replaceAll('#/$defs/', '#/components/schemas/')) as Json;
  const sinId = ({ id: _id, ...resto }: Json) => resto;
  for (const [nombre, def] of Object.entries(($defs ?? {}) as Record<string, Json>)) componentes[nombre] = sinId(reubicar(def));
  const nombre = esquema.meta()?.id;
  if (!nombre) return reubicar(raiz);
  componentes[nombre] = sinId(reubicar(raiz));
  return { $ref: `#/components/schemas/${nombre}` };
}

function parametros(esquema: z.ZodObject | undefined, lugar: 'path' | 'query', componentes: Json): Json[] {
  if (!esquema) return [];
  const { properties = {}, required = [] } = aJsonSchema(esquema, componentes, 'input') as { properties?: Json; required?: string[] };
  return Object.entries(properties).map(([name, schema]) => ({
    name,
    in: lugar,
    required: lugar === 'path' || required.includes(name),
    schema,
  }));
}

function operacion(e: Endpoint, componentes: Json): Json {
  const respuestas: Json = {
    [e.status ?? 200]: {
      description: 'Listo',
      content: { 'application/json': { schema: aJsonSchema(e.respuesta, componentes, 'output'), example: e.ejemploRespuesta } },
    },
  };
  const porStatus = Map.groupBy(erroresDe(e), (x) => x.status);
  for (const [status, errores] of porStatus) {
    respuestas[status] = {
      description: errores.map((x) => `\`${x.codigo}\``).join(', '),
      content: {
        'application/json': {
          schema: aJsonSchema(ErrorRespuesta, componentes, 'output'),
          examples: Object.fromEntries(errores.map((x) => [x.codigo, { value: cuerpoError(x) }])),
        },
      },
    };
  }
  const lista = [...parametros(e.parametros, 'path', componentes), ...parametros(e.filtros, 'query', componentes)];
  return {
    tags: [e.grupo],
    summary: e.resumen,
    description: [e.descripcion, `**Quién:** ${QUIEN[e.acceso].toLowerCase()}.`].filter(Boolean).join('\n\n'),
    operationId: `${e.metodo}${e.ruta.replace('/api', '').replaceAll(/[/{}]+(\w?)/g, (_t, l: string) => l.toUpperCase())}`,
    security: e.acceso === 'publico' ? [] : [{ sesion: [] }],
    ...(lista.length ? { parameters: lista } : {}),
    ...(e.cuerpo
      ? {
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: aJsonSchema(e.cuerpo, componentes, 'input'),
                examples: Object.fromEntries(Object.entries(e.ejemplos ?? {}).map(([n, value]) => [n, { value }])),
              },
            },
          },
        }
      : {}),
    responses: respuestas,
  };
}

export function crearDocumento() {
  const schemas: Json = {};
  const paths: Record<string, Json> = {};
  for (const e of ENDPOINTS) (paths[e.ruta] ??= {})[e.metodo] = operacion(e, schemas);
  return {
    openapi: '3.1.0',
    info: {
      title: 'API de POS Almacén',
      version: '0.1.0',
      description:
        'API del punto de venta. Los montos son enteros en pesos chilenos con IVA incluido y las fechas van en UTC (ISO 8601).\n\n' +
        'Para probarla aquí mismo, ejecuta primero **Iniciar sesión** con el usuario de ejemplo: el navegador guarda la cookie y la envía sola en las demás. ' +
        'Para las rutas de administrador usa `jorge` / `demo-admin-123`.\n\n' +
        'Todos los errores tienen la misma forma: `error` es un mensaje para mostrar y `codigo` es estable, para que un programa decida qué hacer.',
    },
    tags: Object.entries(GRUPOS).map(([name, description]) => ({ name, description })),
    paths,
    components: {
      schemas,
      securitySchemes: { sesion: { type: 'apiKey', in: 'cookie', name: COOKIE_SESION, description: 'La entrega /api/auth/login' } },
    },
  };
}
