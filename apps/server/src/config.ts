import { z } from 'zod';

const esquema = z.object({
  DATABASE_URL: z.string().url(),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CAJA_ID: z.string().min(1).default('caja-1'),
  SESION_HORAS: z.coerce.number().positive().max(24).default(12),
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
