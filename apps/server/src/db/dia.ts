/** El día pedido en $1, o el de hoy en Chile si viene null. */
const DIA = `coalesce($1::date, (now() AT TIME ZONE 'America/Santiago')::date)`;

/** Condición SQL sobre una columna timestamptz. */
export type CondicionDia = (columna: string) => string;

/**
 * La columna cae en el día $1, en hora de Chile.
 *
 * Se compara la columna sola contra dos instantes, el comienzo de ese día y el del siguiente,
 * para que PostgreSQL pueda usar el índice por fecha. Convertir la columna, como en
 * `(creado_en AT TIME ZONE ...)::date = $1`, obliga a leer la tabla completa: con 300.000
 * ventas era decenas de veces más lento. Ver docs/OPTIMIZACION.md.
 */
export const enElDia: CondicionDia = (columna) =>
  `(${columna} >= (${DIA}::timestamp AT TIME ZONE 'America/Santiago')
    AND ${columna} < ((${DIA} + 1)::timestamp AT TIME ZONE 'America/Santiago'))`;
