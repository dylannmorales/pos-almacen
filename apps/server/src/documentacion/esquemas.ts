/**
 * Lo que responde la API. Los cuerpos de entrada no están aquí: la documentación usa los
 * mismos esquemas de Zod con que cada ruta valida, así no pueden decir cosas distintas.
 *
 * Los objetos son estrictos para que la prueba de contrato falle si una respuesta trae un
 * campo sin documentar, o si le falta uno.
 */
import { z } from 'zod';

const pesos = z.int();
const id = z.int().positive();
const fechaHora = z.iso.datetime();
const cantidad = z.number().describe('Unidades, o kilos con hasta 3 decimales');
const medioPago = z.enum(['efectivo', 'debito', 'credito', 'transferencia']);
const rol = z.enum(['cajero', 'admin']);

export const Ok = z.strictObject({ ok: z.literal(true) });

export const ErrorRespuesta = z
  .strictObject({
    error: z.string().describe('Mensaje en español, listo para mostrar en la caja'),
    codigo: z.string().describe('Identificador estable para que un programa distinga el error'),
    detalle: z
      .array(z.strictObject({ campo: z.string(), mensaje: z.string() }))
      .optional()
      .describe('Solo en datos_invalidos: qué campo está mal y por qué'),
  })
  .meta({ id: 'Error' });

export const UsuarioIngresado = z.strictObject({ id, usuario: z.string(), nombre: z.string(), rol });

export const UsuarioSesion = z
  .strictObject({ id, usuario: z.string(), nombre: z.string(), rol, caja: z.string().describe('Caja en que se inició la sesión') })
  .meta({ id: 'UsuarioSesion' });

export const Usuario = z
  .strictObject({
    id,
    usuario: z.string(),
    nombre: z.string(),
    rol,
    activo: z.boolean(),
    bloqueado: z.boolean().describe('Por demasiados intentos fallidos; dura 15 minutos'),
    creado_en: fechaHora,
  })
  .meta({ id: 'Usuario' });

export const Empresa = z.strictObject({
  razon_social: z.string(),
  rut: z.string(),
  giro: z.string(),
  direccion: z.string(),
  comuna: z.string(),
  boleta: z.strictObject({
    proveedor: z.string(),
    valida_ante_sii: z.boolean().describe('Si es false, la boleta debe decir que es una demostración'),
  }),
  pagos: z.strictObject({ proveedor: z.string() }),
});

export const Producto = z
  .strictObject({
    id,
    codigo: z.string().describe('EAN-13, EAN-8 o un código interno'),
    nombre: z.string(),
    categoria: z.string(),
    precio: pesos.describe('Con IVA incluido'),
    stock: cantidad.describe('Puede ser negativo: un error de inventario no impide vender'),
    stock_minimo: cantidad,
    pesable: z.boolean().describe('Se vende por kilo'),
    es_alcohol: z.boolean(),
    activo: z.boolean(),
    stock_bajo: z.boolean(),
  })
  .meta({ id: 'Producto' });

export const MovimientoStock = z
  .strictObject({
    id,
    tipo: z.enum(['ingreso', 'ajuste', 'venta', 'anulacion']),
    cantidad: cantidad.describe('Negativa cuando sale stock'),
    stock_resultante: cantidad,
    motivo: z.string().nullable(),
    creado_en: fechaHora,
    usuario: z.string(),
  })
  .meta({ id: 'MovimientoStock' });

const turno = {
  id,
  caja: z.string(),
  abierto_en: fechaHora,
  abierto_por: z.string(),
  fondo_inicial: pesos,
  ventas: z.int(),
  total_vendido: pesos,
  efectivo_ventas: pesos,
  por_medio: z.partialRecord(medioPago, pesos).describe('Lo cobrado en cada medio de pago usado'),
  devoluciones: z.int().describe('Notas de crédito emitidas en este turno'),
  total_devuelto: pesos,
  efectivo_devuelto: pesos,
  efectivo_esperado: pesos.describe('fondo_inicial + efectivo_ventas − efectivo_devuelto'),
};

export const Turno = z.strictObject(turno).meta({ id: 'Turno' });
export const TurnoActual = z.strictObject({ turno: Turno.nullable().describe('null si la caja está cerrada') });
export const TurnoAbierto = z.strictObject({ turno: Turno });
export const TurnoCerrado = z.strictObject({
  ...turno,
  efectivo_contado: pesos,
  diferencia: pesos.describe('Contado menos esperado: negativa si falta plata'),
});

export const Cierre = z
  .strictObject({
    id,
    caja: z.string(),
    abierto_en: fechaHora,
    cerrado_en: fechaHora,
    abierto_por: z.string(),
    cerrado_por: z.string(),
    fondo_inicial: pesos,
    efectivo_esperado: pesos,
    efectivo_contado: pesos,
    diferencia: pesos,
    notas: z.string().nullable(),
    total_vendido: pesos,
    total_devuelto: pesos,
    efectivo_devuelto: pesos,
  })
  .meta({ id: 'Cierre' });

const LineaVenta = z
  .strictObject({
    producto_id: id,
    codigo: z.string(),
    nombre: z.string(),
    precio_unitario: pesos,
    cantidad,
    subtotal: pesos,
  })
  .meta({ id: 'LineaVenta' });

export const Venta = z
  .strictObject({
    id,
    folio: z.int().nullable().describe('null mientras la venta no se confirma'),
    turno_id: id,
    usuario_id: id,
    caja: z.string(),
    cajero: z.string(),
    creado_en: fechaHora,
    medio_pago: medioPago,
    total: pesos.describe('neto + iva'),
    neto: pesos,
    iva: pesos,
    ajuste_redondeo: pesos.describe('Redondeo del efectivo (Ley 20.956); 0 con tarjeta'),
    a_cobrar: pesos.describe('total + ajuste_redondeo'),
    recibido: pesos.nullable(),
    vuelto: pesos.nullable(),
    codigo_autorizacion: z.string().nullable().describe('Del terminal de pago; null en efectivo'),
    alcohol_confirmado: z.boolean(),
    estado: z.enum(['pendiente', 'emitida', 'fallida', 'anulada']),
    nota: z.string().nullable().describe('Por qué falló, si falló'),
    boleta_proveedor: z.string(),
    boleta_estado: z.enum(['sin_emitir', 'pendiente', 'simulada', 'aceptada', 'rechazada']),
    boleta_track_id: z.string().nullable(),
    nota_credito_folio: z.int().nullable(),
    motivo_anulacion: z.string().nullable(),
    anulada_en: fechaHora.nullable(),
    monto_devuelto: pesos.nullable(),
    reembolso_estado: z.enum(['hecho', 'pendiente']).nullable(),
    lineas: z.array(LineaVenta),
  })
  .meta({ id: 'Venta' });

export const VentaResumida = z
  .strictObject({
    id,
    folio: z.int(),
    creado_en: fechaHora,
    caja: z.string(),
    cajero: z.string(),
    medio_pago: medioPago,
    a_cobrar: pesos,
    items: z.int().describe('Cantidad de líneas'),
    estado: z.enum(['emitida', 'anulada']),
    motivo_anulacion: z.string().nullable(),
    nota_credito_folio: z.int().nullable(),
  })
  .meta({ id: 'VentaResumida' });

export const ReporteDia = z
  .strictObject({
    ventas: z.int().describe('Boletas menos notas de crédito del día'),
    total: pesos,
    iva: pesos.describe('IVA débito del día'),
    anuladas: z.int(),
    ticket_promedio: pesos,
    por_medio: z.array(z.strictObject({ medio_pago: medioPago, ventas: z.int(), total: pesos })),
    mas_vendidos: z.array(z.strictObject({ nombre: z.string(), cantidad, total: pesos })).describe('Hasta 8 productos'),
    por_hora: z.array(z.strictObject({ hora: z.int().describe('0 a 23, hora de Chile'), total: pesos })),
  })
  .meta({ id: 'ReporteDia' });

export const EntradaBitacora = z
  .strictObject({
    id,
    creado_en: fechaHora,
    caja: z.string(),
    accion: z.string(),
    entidad: z.string().nullable(),
    entidad_id: z.string().nullable(),
    detalle: z.record(z.string(), z.unknown()),
    usuario: z.string().nullable().describe('null en un intento de ingreso con un usuario que no existe'),
  })
  .meta({ id: 'EntradaBitacora' });
