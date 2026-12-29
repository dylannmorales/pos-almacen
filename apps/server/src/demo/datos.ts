/**
 * Almacén de ejemplo para probar el sistema o sacar capturas: productos, usuarios,
 * cinco días cerrados y un turno de hoy con ventas. Borra los datos existentes.
 *
 * Usuarios de ejemplo (solo para la base de demostración):
 *   jorge  / demo-admin-123   Administrador
 *   camila / demo-cajera-123  Cajera
 */
import { randomBytes } from 'node:crypto';
import { calcularTotales, completarEan13, subtotalLinea, type MedioPago } from '@pos/core';
import { hashearContrasena } from '../auth/contrasenas.js';
import { migrar } from '../db/migrar.js';
import { enTransaccion, type Cliente, type Pool } from '../db/pool.js';
import { tomarFolio } from '../servicios/boletas.js';

export const USUARIOS_DEMO = 'jorge / demo-admin-123 (administrador), camila / demo-cajera-123 (cajera)';

// [código (12 dígitos o interno), nombre, categoría, precio, stock, mínimo, pesable, alcohol]
type Fila = [string, string, string, number, number, number, boolean?, boolean?];
const productos: Fila[] = [
  ['780100000105', 'Fideos spaghetti 400 g', 'Abarrotes', 890, 40, 12],
  ['780200000201', 'Leche entera 1 L', 'Lácteos', 1190, 48, 12],
  ['780300000301', 'Bebida cola 1,5 L', 'Bebidas', 1890, 24, 8],
  ['780400000402', 'Galletas de vino 150 g', 'Snacks', 790, 22, 8],
  ['780100000110', 'Huevos color 12 un.', 'Abarrotes', 3490, 9, 5],
  ['780100000101', 'Pan de molde blanco 560 g', 'Abarrotes', 2290, 18, 6],
  ['780100000102', 'Arroz grado 2 1 kg', 'Abarrotes', 1590, 32, 10],
  ['780100000103', 'Aceite vegetal 1 L', 'Abarrotes', 2790, 4, 6],
  ['780100000104', 'Azúcar 1 kg', 'Abarrotes', 1290, 25, 8],
  ['780100000106', 'Salsa de tomate 200 g', 'Abarrotes', 590, 36, 10],
  ['780100000107', 'Té negro 100 bolsitas', 'Abarrotes', 2990, 12, 4],
  ['780100000108', 'Café instantáneo 170 g', 'Abarrotes', 4990, 7, 3],
  ['780100000109', 'Harina sin polvos 1 kg', 'Abarrotes', 1090, 20, 6],
  ['780200000202', 'Mantequilla con sal 250 g', 'Lácteos', 2690, 10, 4],
  ['780200000203', 'Yogur frutilla 125 g', 'Lácteos', 390, 30, 12],
  ['780200000204', 'Queso gauda laminado 250 g', 'Fiambrería', 3290, 3, 4],
  ['780200000205', 'Jamón de pierna 250 g', 'Fiambrería', 2890, 8, 4],
  ['780300000302', 'Agua mineral sin gas 1,6 L', 'Bebidas', 990, 30, 8],
  ['780300000303', 'Jugo néctar durazno 1,5 L', 'Bebidas', 1490, 14, 6],
  ['780400000401', 'Papas fritas 230 g', 'Snacks', 2190, 15, 5],
  ['780400000403', 'Chocolate de leche 100 g', 'Snacks', 1490, 2, 5],
  ['780500000501', 'Papel higiénico 4 rollos', 'Limpieza', 2590, 16, 5],
  ['780500000502', 'Lavalozas 750 ml', 'Limpieza', 1690, 11, 4],
  ['780500000503', 'Detergente líquido 3 L', 'Limpieza', 7990, 5, 2],
  ['780600000601', 'Cerveza lager lata 470 cc', 'Alcoholes', 1290, 36, 12, false, true],
  ['780600000602', 'Vino tinto 750 ml', 'Alcoholes', 3990, 10, 4, false, true],
  ['PAN-KG', 'Pan corriente (kg)', 'Panadería', 2390, 25, 5, true],
  ['QUESO-KG', 'Queso mantecoso (kg)', 'Fiambrería', 11990, 4.2, 1, true],
];

export async function cargarDatosDemo(pool: Pool, caja: string): Promise<void> {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar(pool);

  // Generador pseudoaleatorio fijo: los datos salen iguales cada vez.
  let semilla = 7;
  const azar = () => ((semilla = (semilla * 16807) % 2147483647) - 1) / 2147483646;

  await enTransaccion(pool, async (c: Cliente) => {
    await c.query(
      "UPDATE empresa SET razon_social = 'Almacén La Esquina', rut = '76.123.456-7', direccion = 'Av. Ejemplo 1234', comuna = 'Ñuñoa'",
    );
    const u = await c.query<{ id: number }>(
      `INSERT INTO usuarios (usuario, nombre, rol, password_hash) VALUES
         ('jorge', 'Jorge Soto', 'admin', $1), ('camila', 'Camila Rojas', 'cajero', $2) RETURNING id`,
      [await hashearContrasena('demo-admin-123'), await hashearContrasena('demo-cajera-123')],
    );
    const [jorge, camila] = u.rows.map((r) => r.id) as [number, number];
    // Otros cajeros de ejemplo: uno activo y uno desactivado, con claves al azar que nadie conoce.
    await c.query(
      `INSERT INTO usuarios (usuario, nombre, rol, password_hash, activo) VALUES
         ('diego', 'Diego Fuentes', 'cajero', $1, true), ('paula', 'Paula Muñoz', 'cajero', $1, false)`,
      [await hashearContrasena(randomBytes(16).toString('hex'))],
    );

    const ids: { id: number; codigo: string; nombre: string; precio: number; pesable: boolean }[] = [];
    for (const [cod, nombre, cat, precio, stock, minimo, pesable = false, alcohol = false] of productos) {
      const codigo = /^\d{12}$/.test(cod) ? completarEan13(cod) : cod;
      const r = await c.query<{ id: number }>(
        `INSERT INTO productos (codigo, nombre, categoria, precio, stock, stock_minimo, pesable, es_alcohol)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [codigo, nombre, cat, precio, stock, minimo, pesable, alcohol],
      );
      await c.query(
        "INSERT INTO movimientos_stock (producto_id, tipo, cantidad, stock_resultante, motivo, usuario_id) VALUES ($1, 'ingreso', $2, $2, 'Stock inicial', $3)",
        [r.rows[0]!.id, stock, jorge],
      );
      ids.push({ id: r.rows[0]!.id, codigo, nombre, precio, pesable });
    }

    const ahora = Date.now();
    const hoy9 = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }) + 'T09:00:00-03:00').getTime();

    async function turno(inicio: number, fin: number, nVentas: number, cerrar: boolean, descuadre = 0) {
      const t = await c.query<{ id: number }>(
        'INSERT INTO turnos_caja (caja, abierto_por, abierto_en, fondo_inicial) VALUES ($1, $2, $3, 50000) RETURNING id',
        [caja, camila, new Date(inicio)],
      );
      const turnoId = t.rows[0]!.id;
      await c.query(
        "INSERT INTO bitacora (creado_en, usuario_id, caja, accion, entidad, entidad_id, detalle) VALUES ($1, $2, $3, 'caja_abierta', 'turno', $4, $5)",
        [new Date(inicio), camila, caja, turnoId, { fondo_inicial: 50000 }],
      );
      let efectivo = 0;
      let vendido = 0;
      for (let i = 0; i < nVentas; i++) {
        const cuando = new Date(inicio + ((fin - inicio) * (i + 1)) / (nVentas + 1));
        const elegidos = new Map<number, number>();
        const k = 1 + Math.floor(azar() * 4);
        for (let j = 0; j < k; j++) {
          const p = ids[Math.floor(azar() * ids.length)]!;
          elegidos.set(p.id, p.pesable ? Math.round((0.25 + azar()) * 1000) / 1000 : 1 + Math.floor(azar() * 2));
        }
        const lineas = [...elegidos].map(([id, cantidad]) => {
          const p = ids.find((x) => x.id === id)!;
          return { ...p, precioUnitario: p.precio, cantidad };
        });
        const r = azar();
        const medio: MedioPago = r < 0.5 ? 'efectivo' : r < 0.85 ? 'debito' : 'credito';
        const tot = calcularTotales(lineas, medio);
        const recibido = medio === 'efectivo' ? Math.ceil(tot.aCobrar / 5000) * 5000 : null;
        if (medio === 'efectivo') efectivo += tot.aCobrar;
        vendido += tot.aCobrar;
        const folio = await tomarFolio(c, 39);
        const v = await c.query<{ id: number }>(
          `INSERT INTO ventas (folio, turno_id, usuario_id, caja, creado_en, medio_pago, total, neto, iva, ajuste_redondeo, a_cobrar, recibido, vuelto,
                               codigo_autorizacion, alcohol_confirmado, boleta_proveedor, estado)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'simulado','emitida') RETURNING id`,
          [
            folio,
            turnoId,
            camila,
            caja,
            cuando,
            medio,
            tot.total,
            tot.neto,
            tot.iva,
            tot.ajusteRedondeo,
            tot.aCobrar,
            recibido,
            recibido === null ? null : recibido - tot.aCobrar,
            medio === 'efectivo' ? null : String(100000 + Math.floor(azar() * 899999)),
            true,
          ],
        );
        await c.query(
          "INSERT INTO envios_sii (tipo_dte, folio, venta_id, estado, creado_en, enviado_en) VALUES (39, $1, $2, 'simulada', $3, $3)",
          [folio, v.rows[0]!.id, cuando],
        );
        for (const l of lineas) {
          await c.query(
            'INSERT INTO venta_lineas (venta_id, producto_id, codigo, nombre, precio_unitario, cantidad, subtotal) VALUES ($1,$2,$3,$4,$5,$6,$7)',
            [v.rows[0]!.id, l.id, l.codigo, l.nombre, l.precio, l.cantidad, subtotalLinea(l)],
          );
        }
        await c.query(
          "INSERT INTO bitacora (creado_en, usuario_id, caja, accion, entidad, entidad_id, detalle) VALUES ($1, $2, $3, 'venta', 'venta', $4, $5)",
          [cuando, camila, caja, v.rows[0]!.id, { folio, total: tot.aCobrar, medio }],
        );
      }
      if (cerrar) {
        const esperado = 50000 + efectivo;
        const contado = esperado + descuadre;
        await c.query(
          `UPDATE turnos_caja SET cerrado_por = $2, cerrado_en = $3, efectivo_esperado = $4, efectivo_contado = $5, diferencia = $6,
                  total_vendido = $7, total_devuelto = 0, efectivo_devuelto = 0 WHERE id = $1`,
          [turnoId, camila, new Date(fin), esperado, contado, contado - esperado, vendido],
        );
        await c.query(
          "INSERT INTO bitacora (creado_en, usuario_id, caja, accion, entidad, entidad_id, detalle) VALUES ($1, $2, $3, 'caja_cerrada', 'turno', $4, $5)",
          [new Date(fin), camila, caja, turnoId, { esperado, contado, diferencia: descuadre }],
        );
      }
    }

    const dia = 24 * 3600e3;
    // Cinco días anteriores cerrados, con algún descuadre chico como en la vida real.
    const dias: [number, number][] = [
      [24, 0],
      [27, 500],
      [19, 0],
      [25, -200],
      [18, 0],
    ];
    for (const [i, [n, descuadre]] of dias.entries()) {
      const inicio = hoy9 - (5 - i) * dia;
      await turno(inicio, inicio + 11 * 3600e3, n, true, descuadre);
    }
    const finHoy = Math.max(hoy9 + 3600e3, Math.min(ahora - 60e3, hoy9 + 11 * 3600e3));
    await turno(hoy9, finHoy, 22, false);
    // Ventas de hoy quedan con fecha en el pasado aunque se cargue de madrugada.
  });
}
