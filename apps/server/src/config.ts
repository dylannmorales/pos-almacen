import { z } from 'zod';

const esquema = z.object({
  // postgres://... o pglite://carpeta (PostgreSQL integrado, para la demostración).
  DATABASE_URL: z.string().refine((v) => v.startsWith('pglite:') || URL.canParse(v), 'debe ser una URL postgres:// o pglite://'),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CAJA_ID: z.string().min(1).default('caja-1'),
  SESION_HORAS: z.coerce.number().positive().max(24).default(12),
  // Intentos de inicio de sesión por minuto desde una misma IP, sumando todos los usuarios.
  LOGIN_INTENTOS_POR_MINUTO: z.coerce.number().int().positive().default(10),
  // Servicios externos. Solo hay versiones simuladas: las reales exigen contrato y credenciales de un almacén.
  BOLETA_PROVEEDOR: z.enum(['simulado']).default('simulado'),
  PAGO_PROVEEDOR: z.enum(['simulado']).default('simulado'),
  // Carpeta con la pantalla web compilada (apps/web/dist). Vacío: solo API.
  WEB_DIR: z.string().optional(),
});

export type Config = z.infer<typeof esquema>;

export function leerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = esquema.safeParse(env);
  if (!r.success) {
    const detalle = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida: ${detalle}`);
  }
  return r.data;
}
