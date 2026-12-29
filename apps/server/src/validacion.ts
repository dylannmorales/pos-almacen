/** Piezas de validación que comparten varias rutas. */
import { z } from 'zod';

/** El id de la ruta. El máximo es el de integer en PostgreSQL: uno mayor no puede existir. */
export const paramId = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

/** Un día del calendario. Rechaza también fechas imposibles como 2026-02-30. */
export const fecha = z.iso.date('Usa una fecha real con formato AAAA-MM-DD');

/** Filtro de un día; sin fecha es hoy, en hora de Chile. */
export const filtroDia = z.object({ fecha: fecha.optional() });
