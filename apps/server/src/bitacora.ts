import type { Cliente, Pool } from './db/pool.js';

export interface EntradaBitacora {
  usuarioId: number | null;
  caja: string;
  accion: string;
  entidad?: string;
  entidadId?: string | number;
  detalle?: Record<string, unknown>;
}

/** Registra una acción. Usa el mismo cliente de la transacción para que ambas queden o ninguna. */
export async function registrar(db: Pool | Cliente, e: EntradaBitacora): Promise<void> {
  await db.query('INSERT INTO bitacora (usuario_id, caja, accion, entidad, entidad_id, detalle) VALUES ($1, $2, $3, $4, $5, $6)', [
    e.usuarioId,
    e.caja,
    e.accion,
    e.entidad ?? null,
    e.entidadId == null ? null : String(e.entidadId),
    e.detalle ?? {},
  ]);
}
