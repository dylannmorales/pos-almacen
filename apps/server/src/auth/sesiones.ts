import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from '../db/pool.js';

export type Rol = 'cajero' | 'admin';

export interface UsuarioSesion {
  id: number;
  usuario: string;
  nombre: string;
  rol: Rol;
  caja: string;
}

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export async function crearSesion(pool: Pool, usuarioId: number, caja: string, horas: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await pool.query("INSERT INTO sesiones (token_hash, usuario_id, caja, expira_en) VALUES ($1, $2, $3, now() + $4 * interval '1 hour')", [
    hashToken(token),
    usuarioId,
    caja,
    horas,
  ]);
  return token;
}

export async function buscarSesion(pool: Pool, token: string): Promise<UsuarioSesion | null> {
  const { rows } = await pool.query<UsuarioSesion>(
    `SELECT u.id, u.usuario, u.nombre, u.rol, s.caja
       FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.token_hash = $1 AND s.expira_en > now() AND u.activo`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

export async function cerrarSesion(pool: Pool, token: string): Promise<void> {
  await pool.query('DELETE FROM sesiones WHERE token_hash = $1', [hashToken(token)]);
}

export async function cerrarSesionesDeUsuario(pool: Pool, usuarioId: number): Promise<void> {
  await pool.query('DELETE FROM sesiones WHERE usuario_id = $1', [usuarioId]);
}
