/** La misma documentación en Markdown, para leerla en GitHub sin levantar el servidor. */
import { ENDPOINTS, GRUPOS } from './endpoints.js';
import { crearDocumento, cuerpoError, erroresDe, QUIEN } from './openapi.js';

type Esquema = {
  $ref?: string;
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  format?: string;
  items?: Esquema;
  anyOf?: Esquema[];
  properties?: Record<string, Esquema>;
  required?: string[];
  default?: unknown;
  description?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  minLength?: number;
  maxLength?: number;
};

const celda = (t: string) => t.replaceAll('|', '\\|').replaceAll('\n', ' ');
const json = (v: unknown) => '```json\n' + JSON.stringify(v, null, 2) + '\n```';
const NOMBRES: Record<string, string> = {
  string: 'texto',
  integer: 'entero',
  number: 'número',
  boolean: 'sí/no',
  null: 'null',
  object: 'objeto',
};

function tipo(e: Esquema): string {
  if (e.$ref) return e.$ref.split('/').at(-1)!;
  if (e.anyOf) return e.anyOf.map(tipo).join(' o ');
  if (e.enum) return e.enum.map((v) => `\`${String(v)}\``).join(', ');
  if (e.type === 'array') return `lista de ${tipo(e.items ?? {})}`;
  if (e.format === 'date') return 'fecha AAAA-MM-DD';
  if (e.format === 'date-time') return 'fecha y hora ISO 8601';
  return [e.type ?? 'texto']
    .flat()
    .map((t) => NOMBRES[t] ?? t)
    .join(' o ');
}

function reglas(e: Esquema, obligatorio: boolean): string {
  const min = e.minimum ?? (e.exclusiveMinimum === undefined ? undefined : `más de ${e.exclusiveMinimum}`);
  return [
    obligatorio ? 'obligatorio' : 'opcional',
    e.default !== undefined && `por defecto \`${JSON.stringify(e.default)}\``,
    min !== undefined && (typeof min === 'number' ? `mínimo ${min.toLocaleString('es-CL')}` : min),
    e.maximum !== undefined && `máximo ${e.maximum.toLocaleString('es-CL')}`,
    e.minLength !== undefined && e.minLength > 1 && `desde ${e.minLength} caracteres`,
    e.maxLength !== undefined && `hasta ${e.maxLength} caracteres`,
    e.description,
  ]
    .filter(Boolean)
    .join('; ');
}

function campos(e: Esquema, prefijo = ''): string[] {
  return Object.entries(e.properties ?? {}).flatMap(([nombre, p]) => {
    const fila = `| \`${prefijo}${nombre}\` | ${celda(tipo(p))} | ${celda(reglas(p, e.required?.includes(nombre) ?? false))} |`;
    return p.type === 'array' && p.items?.properties ? [fila, ...campos(p.items, `${prefijo}${nombre}[].`)] : [fila];
  });
}

const tabla = (filas: string[]) => ['| Campo | Tipo | Reglas |', '| --- | --- | --- |', ...filas].join('\n');
/** Igual que GitHub: el ancla de un título en minúsculas, sin puntuación y con guiones. */
const ancla = (t: string) =>
  t
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\s_-]/gu, '')
    .replaceAll(' ', '-');

export function crearMarkdown(): string {
  const doc = crearDocumento();
  const titulo = (metodo: string, ruta: string) => `${metodo.toUpperCase()} ${ruta}`;
  const partes = [
    '# API de POS Almacén',
    '<!-- Generado con `npm run docs:api` desde apps/server/src/documentacion. No editar a mano. -->',
    'Con el sistema corriendo (`npm run demo`), la misma documentación se puede navegar y **probar** en http://localhost:3000/api/docs. El documento OpenAPI 3.1 está en [openapi.json](openapi.json).',
    'Los montos son enteros en pesos chilenos con IVA incluido, y las fechas van en UTC (ISO 8601). La sesión viaja en una cookie `httpOnly` que entrega el inicio de sesión:',
    '```bash\ncurl -c sesion.txt -H \'Content-Type: application/json\' \\\n  -d \'{"usuario":"camila","password":"demo-cajera-123"}\' http://localhost:3000/api/auth/login\ncurl -b sesion.txt http://localhost:3000/api/caja/actual\n```',
    'Todos los errores tienen la misma forma. `error` es un mensaje para mostrar en la caja y `codigo` es estable, para que un programa decida qué hacer:',
    json({ error: 'La caja ya está abierta', codigo: 'caja_abierta' }),
    'Con `datos_invalidos` viene además `detalle`, con cada campo que está mal. Un error inesperado responde 500 con el código `interno`, sin detalles técnicos.',
    '## Endpoints',
  ];
  for (const [grupo, descripcion] of Object.entries(GRUPOS)) {
    partes.push(`**${grupo}.** ${descripcion}`);
    partes.push(
      ['| Endpoint | Para qué | Quién |', '| --- | --- | --- |']
        .concat(
          ENDPOINTS.filter((e) => e.grupo === grupo).map((e) => {
            const t = titulo(e.metodo, e.ruta);
            return `| [\`${t}\`](#${ancla(t)}) | ${e.resumen} | ${QUIEN[e.acceso]} |`;
          }),
        )
        .join('\n'),
    );
  }
  for (const grupo of Object.keys(GRUPOS)) {
    partes.push(`## ${grupo}`);
    for (const e of ENDPOINTS.filter((x) => x.grupo === grupo)) {
      const op = doc.paths[e.ruta]![e.metodo] as {
        parameters?: { name: string; in: string; required: boolean; schema: Esquema }[];
        requestBody?: { content: { 'application/json': { schema: Esquema } } };
      };
      partes.push(`### ${titulo(e.metodo, e.ruta)}`, `**${e.resumen}.** ${QUIEN[e.acceso]}.`);
      if (e.descripcion) partes.push(e.descripcion);
      if (op.parameters) {
        partes.push(
          ['| Parámetro | Dónde | Tipo | Reglas |', '| --- | --- | --- | --- |']
            .concat(
              op.parameters.map(
                (p) =>
                  `| \`${p.name}\` | ${p.in === 'path' ? 'ruta' : 'filtro'} | ${celda(tipo(p.schema))} | ${celda(reglas(p.schema, p.required))} |`,
              ),
            )
            .join('\n'),
        );
      }
      if (op.requestBody) partes.push(tabla(campos(op.requestBody.content['application/json'].schema)));
      for (const [nombre, valor] of Object.entries(e.ejemplos ?? {})) partes.push(`Ejemplo: ${nombre}`, json(valor));
      partes.push(`Responde \`${e.status ?? 200}\``, json(e.ejemploRespuesta));
      const errores = erroresDe(e);
      if (errores.length) {
        partes.push(
          ['| Error | Código | Ejemplo de mensaje |', '| --- | --- | --- |']
            .concat(
              errores.map((x) => {
                const { error, detalle } = cuerpoError(x);
                const d = detalle?.[0];
                return `| ${x.status} | \`${x.codigo}\` | ${celda(d ? `${error}: ${d.campo ? `\`${d.campo}\`, ` : ''}${d.mensaje}` : error)} |`;
              }),
            )
            .join('\n'),
        );
      }
    }
  }
  return partes.join('\n\n') + '\n';
}
