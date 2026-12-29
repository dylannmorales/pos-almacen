/**
 * Cada endpoint de la API: para qué sirve, quién puede usarlo, qué recibe, qué responde y
 * qué errores da. De aquí salen la página /api/docs y docs/API.md.
 *
 * test/contrato.test.ts comprueba esta lista contra el servidor real: que no falte ninguna
 * ruta, que cada respuesta calce con su esquema y que cada error documentado exista.
 */
import { z } from 'zod';
import { cuerpoLogin, MAX_INTENTOS, MINUTOS_BLOQUEO } from '../rutas/auth.js';
import { filtrosBitacora } from '../rutas/bitacora.js';
import { cuerpoAbrir, cuerpoCerrar } from '../rutas/caja.js';
import { cambioProducto, filtrosProductos, movimiento, nuevoProducto, paramCodigo } from '../rutas/productos.js';
import { cambioUsuario, cuerpoContrasena, cuerpoContrasenaPropia, nuevoUsuario } from '../rutas/usuarios.js';
import { cuerpoAnular, nuevaVenta } from '../rutas/ventas.js';
import { filtroDia, paramId } from '../validacion.js';
import * as r from './esquemas.js';

export type Acceso = 'publico' | 'sesion' | 'admin';

export interface ErrorDocumentado {
  status: number;
  codigo: string;
  error: string;
  detalle?: { campo: string; mensaje: string }[];
}

export interface Endpoint {
  metodo: 'get' | 'post' | 'patch';
  ruta: string;
  grupo: string;
  resumen: string;
  descripcion?: string;
  acceso: Acceso;
  parametros?: z.ZodObject;
  filtros?: z.ZodObject;
  cuerpo?: z.ZodType;
  ejemplos?: Record<string, unknown>;
  status?: number;
  respuesta: z.ZodType;
  ejemploRespuesta: unknown;
  /** Además de los que dependen del acceso (401 y 403), que se agregan solos. */
  errores?: ErrorDocumentado[];
}

export const GRUPOS = {
  Sesión: 'Entrar, salir y saber quién está usando la caja. La sesión viaja en la cookie `pos_sesion`, que JavaScript no puede leer.',
  Productos: 'Catálogo y stock. Cada cambio de stock guarda quién, cuándo y por qué.',
  Caja: 'Turnos: apertura con fondo inicial y cierre con arqueo.',
  Ventas: 'Vender, consultar boletas y anular con nota de crédito.',
  Reportes: 'Resumen del día y bitácora de auditoría.',
  Usuarios: 'Cajeros y administradores.',
  Sistema: 'Datos del almacén y estado del servidor.',
};

const e = (status: number, codigo: string, error: string, detalle?: ErrorDocumentado['detalle']): ErrorDocumentado => ({
  status,
  codigo,
  error,
  ...(detalle ? { detalle } : {}),
});
const invalido = (campo: string, mensaje: string) => e(400, 'datos_invalidos', 'Datos inválidos', [{ campo, mensaje }]);
const idInvalido = invalido('id', 'Entrada inválida: se esperaba número, recibido NaN');
const fechaInvalida = invalido('fecha', 'Usa una fecha real con formato AAAA-MM-DD');
const noExiste = (que: string) => e(404, 'no_encontrado', `${que} no existe`);
const sinFolios = e(503, 'sin_folios', 'No quedan folios autorizados. Pide un CAF nuevo al SII');
const porUnidad = e(400, 'cantidad_no_entera', 'Este producto se vende por unidad: la cantidad debe ser entera');
const duplicado = e(409, 'duplicado', 'Ya existe un registro con ese valor');

export const ERRORES_ACCESO: Record<Acceso, ErrorDocumentado[]> = {
  publico: [],
  sesion: [e(401, 'no_autenticado', 'Debes iniciar sesión')],
  admin: [e(401, 'no_autenticado', 'Debes iniciar sesión'), e(403, 'prohibido', 'No tienes permiso para esta acción')],
};

const camila = { id: 2, usuario: 'camila', nombre: 'Camila Rojas', rol: 'cajero' };
const usuarioCamila = { ...camila, activo: true, bloqueado: false, creado_en: '2026-12-01T12:00:00.000Z' };
const leche = {
  id: 2,
  codigo: '7802000002014',
  nombre: 'Leche entera 1 L',
  categoria: 'Lácteos',
  precio: 1190,
  stock: 48,
  stock_minimo: 12,
  pesable: false,
  es_alcohol: false,
  activo: true,
  stock_bajo: false,
};
const turno = {
  id: 6,
  caja: 'caja-1',
  abierto_en: '2026-12-29T12:00:00.000Z',
  abierto_por: 'Camila Rojas',
  fondo_inicial: 50000,
  ventas: 2,
  total_vendido: 7630,
  efectivo_ventas: 6150,
  por_medio: { efectivo: 6150, debito: 1480 },
  devoluciones: 0,
  total_devuelto: 0,
  efectivo_devuelto: 0,
  efectivo_esperado: 56150,
};
const turnoNuevo = { ...turno, ventas: 0, total_vendido: 0, efectivo_ventas: 0, por_medio: {}, efectivo_esperado: 50000 };
const venta = {
  id: 136,
  folio: 136,
  turno_id: 6,
  usuario_id: 2,
  caja: 'caja-1',
  cajero: 'Camila Rojas',
  creado_en: '2026-12-29T15:04:05.000Z',
  medio_pago: 'efectivo',
  total: 3467,
  neto: 2913,
  iva: 554,
  ajuste_redondeo: 3,
  a_cobrar: 3470,
  recibido: 5000,
  vuelto: 1530,
  codigo_autorizacion: null,
  alcohol_confirmado: false,
  estado: 'emitida',
  nota: null,
  boleta_proveedor: 'simulado',
  boleta_estado: 'simulada',
  boleta_track_id: null,
  nota_credito_folio: null,
  motivo_anulacion: null,
  anulada_en: null,
  monto_devuelto: null,
  reembolso_estado: null,
  lineas: [
    { producto_id: 2, codigo: '7802000002014', nombre: 'Leche entera 1 L', precio_unitario: 1190, cantidad: 2, subtotal: 2380 },
    { producto_id: 27, codigo: 'PAN-KG', nombre: 'Pan corriente (kg)', precio_unitario: 2390, cantidad: 0.455, subtotal: 1087 },
  ],
};

export const ENDPOINTS: Endpoint[] = [
  // Sesión
  {
    metodo: 'post',
    ruta: '/api/auth/login',
    grupo: 'Sesión',
    resumen: 'Iniciar sesión',
    descripcion:
      'Responde con la cookie `pos_sesion` (`httpOnly`, `SameSite=Strict`), y el navegador la envía sola en las siguientes peticiones.\n\n' +
      `Usuario inexistente, clave mala, cuenta desactivada y cuenta bloqueada responden **lo mismo**, para no revelar qué usuarios existen. Tras ${MAX_INTENTOS} fallos la cuenta se bloquea ${MINUTOS_BLOQUEO} minutos.`,
    acceso: 'publico',
    cuerpo: cuerpoLogin,
    ejemplos: { 'Cajera de la demo': { usuario: 'camila', password: 'demo-cajera-123' } },
    respuesta: r.UsuarioIngresado,
    ejemploRespuesta: camila,
    errores: [
      invalido('password', 'Demasiado pequeño: se esperaba que texto tuviera >=1 caracteres'),
      e(
        401,
        'credenciales',
        `Usuario o contraseña incorrectos. Tras ${MAX_INTENTOS} intentos fallidos la cuenta se bloquea ${MINUTOS_BLOQUEO} minutos`,
      ),
      e(429, 'demasiados_intentos', 'Demasiados intentos desde este equipo. Espera un minuto y vuelve a intentar'),
    ],
  },
  {
    metodo: 'post',
    ruta: '/api/auth/logout',
    grupo: 'Sesión',
    resumen: 'Cerrar sesión',
    acceso: 'sesion',
    respuesta: r.Ok,
    ejemploRespuesta: { ok: true },
  },
  {
    metodo: 'get',
    ruta: '/api/auth/yo',
    grupo: 'Sesión',
    resumen: 'Usuario de la sesión',
    acceso: 'sesion',
    respuesta: r.UsuarioSesion,
    ejemploRespuesta: { ...camila, caja: 'caja-1' },
  },

  // Productos
  {
    metodo: 'get',
    ruta: '/api/productos',
    grupo: 'Productos',
    resumen: 'Buscar productos',
    descripcion: 'Busca en nombre, categoría y código. Sin filtros devuelve los productos activos por orden alfabético.',
    acceso: 'sesion',
    filtros: filtrosProductos,
    respuesta: z.array(r.Producto),
    ejemploRespuesta: [leche],
    errores: [invalido('limite', 'Demasiado grande: se esperaba que número fuera <=500')],
  },
  {
    metodo: 'get',
    ruta: '/api/productos/codigo/{codigo}',
    grupo: 'Productos',
    resumen: 'Producto por su código de barras',
    descripcion: 'Valida el dígito verificador: un código mal leído da 400, y uno bien leído que no existe da 404.',
    acceso: 'sesion',
    parametros: paramCodigo,
    respuesta: r.Producto,
    ejemploRespuesta: leche,
    errores: [invalido('codigo', 'El dígito verificador del EAN-13 no calza'), noExiste('El producto')],
  },
  {
    metodo: 'post',
    ruta: '/api/productos',
    grupo: 'Productos',
    resumen: 'Crear un producto',
    acceso: 'admin',
    cuerpo: nuevoProducto,
    ejemplos: {
      'Por unidad': { codigo: '7801610001196', nombre: 'Bebida lima limón 1,5 L', categoria: 'Bebidas', precio: 1790, stock_inicial: 24 },
      'Por kilo': { codigo: 'TOMATE-KG', nombre: 'Tomate (kg)', categoria: 'Verduras', precio: 1490, pesable: true, stock_inicial: 12.5 },
    },
    status: 201,
    respuesta: r.Producto,
    ejemploRespuesta: {
      ...leche,
      id: 29,
      codigo: '7801610001196',
      nombre: 'Bebida lima limón 1,5 L',
      categoria: 'Bebidas',
      precio: 1790,
      stock: 24,
      stock_minimo: 0,
    },
    errores: [invalido('precio', 'Entrada inválida: se esperaba número, recibido indefinido'), porUnidad, duplicado],
  },
  {
    metodo: 'patch',
    ruta: '/api/productos/{id}',
    grupo: 'Productos',
    resumen: 'Editar un producto',
    descripcion:
      'Solo los campos enviados cambian. La bitácora guarda el valor anterior y el nuevo. Para dejar de vender un producto sin borrar su historia, usa `activo: false`.',
    acceso: 'admin',
    parametros: paramId,
    cuerpo: cambioProducto,
    ejemplos: { 'Cambiar el precio': { precio: 1250 } },
    respuesta: r.Producto,
    ejemploRespuesta: { ...leche, precio: 1250 },
    errores: [invalido('', 'No hay cambios'), noExiste('El producto')],
  },
  {
    metodo: 'post',
    ruta: '/api/productos/{id}/stock',
    grupo: 'Productos',
    resumen: 'Ingresar mercadería o ajustar stock',
    descripcion: 'Un `ingreso` suma. Un `ajuste` suma o descuenta (cantidad negativa) y exige un motivo: merma, vencido, conteo.',
    acceso: 'admin',
    parametros: paramId,
    cuerpo: movimiento,
    ejemplos: {
      'Llegó mercadería': { tipo: 'ingreso', cantidad: 24, motivo: 'Factura 1822' },
      'Producto vencido': { tipo: 'ajuste', cantidad: -2, motivo: 'Vencido' },
    },
    status: 201,
    respuesta: r.Producto,
    ejemploRespuesta: { ...leche, stock: 72 },
    errores: [
      invalido('cantidad', 'La cantidad no puede ser cero'),
      e(400, 'cantidad_invalida', 'Un ingreso debe ser positivo; usa un ajuste para descontar'),
      e(400, 'motivo_requerido', 'Un ajuste de stock necesita un motivo (merma, vencido, conteo, etc.)'),
      porUnidad,
      noExiste('El producto'),
    ],
  },
  {
    metodo: 'get',
    ruta: '/api/productos/{id}/movimientos',
    grupo: 'Productos',
    resumen: 'Historial de stock de un producto',
    descripcion: 'Los últimos 200 movimientos, del más nuevo al más antiguo.',
    acceso: 'admin',
    parametros: paramId,
    respuesta: z.array(r.MovimientoStock),
    ejemploRespuesta: [
      {
        id: 160,
        tipo: 'venta',
        cantidad: -2,
        stock_resultante: 46,
        motivo: 'Boleta 136',
        creado_en: venta.creado_en,
        usuario: 'Camila Rojas',
      },
    ],
    errores: [idInvalido],
  },

  // Caja
  {
    metodo: 'get',
    ruta: '/api/caja/actual',
    grupo: 'Caja',
    resumen: 'Turno abierto y lo vendido hasta ahora',
    acceso: 'sesion',
    respuesta: r.TurnoActual,
    ejemploRespuesta: { turno },
  },
  {
    metodo: 'post',
    ruta: '/api/caja/abrir',
    grupo: 'Caja',
    resumen: 'Abrir la caja',
    acceso: 'sesion',
    cuerpo: cuerpoAbrir,
    ejemplos: { 'Con sencillo para dar vuelto': { fondo_inicial: 50000 } },
    status: 201,
    respuesta: r.TurnoAbierto,
    ejemploRespuesta: { turno: turnoNuevo },
    errores: [
      invalido('fondo_inicial', 'Demasiado pequeño: se esperaba que número fuera >=0'),
      e(409, 'caja_abierta', 'La caja ya está abierta'),
    ],
  },
  {
    metodo: 'post',
    ruta: '/api/caja/cerrar',
    grupo: 'Caja',
    resumen: 'Cerrar la caja con arqueo',
    descripcion:
      'Compara el efectivo contado con el esperado y guarda los totales: lo que pase después no cambia un cierre. Espera a que terminen las ventas en curso.',
    acceso: 'sesion',
    cuerpo: cuerpoCerrar,
    ejemplos: { 'Faltan $150': { efectivo_contado: 56000, notas: 'Error al dar vuelto' } },
    respuesta: r.TurnoCerrado,
    ejemploRespuesta: { ...turno, efectivo_contado: 56000, diferencia: -150 },
    errores: [
      invalido('efectivo_contado', 'Entrada inválida: se esperaba número, recibido indefinido'),
      e(409, 'caja_cerrada', 'La caja no está abierta'),
    ],
  },
  {
    metodo: 'get',
    ruta: '/api/caja/cierres',
    grupo: 'Caja',
    resumen: 'Últimos 30 cierres',
    acceso: 'sesion',
    respuesta: z.array(r.Cierre),
    ejemploRespuesta: [
      {
        id: 5,
        caja: 'caja-1',
        abierto_en: '2026-12-28T12:00:00.000Z',
        cerrado_en: '2026-12-28T23:00:00.000Z',
        abierto_por: 'Camila Rojas',
        cerrado_por: 'Camila Rojas',
        fondo_inicial: 50000,
        efectivo_esperado: 92340,
        efectivo_contado: 92340,
        diferencia: 0,
        notas: null,
        total_vendido: 121870,
        total_devuelto: 0,
        efectivo_devuelto: 0,
      },
    ],
  },

  // Ventas
  {
    metodo: 'post',
    ruta: '/api/ventas',
    grupo: 'Ventas',
    resumen: 'Registrar una venta',
    descripcion:
      'Los precios salen de la base: un precio enviado en el cuerpo se ignora. En efectivo se redondea según la Ley 20.956 y se calcula el vuelto; con tarjeta se cobra exacto en el terminal, sin ninguna transacción de la base abierta.\n\n' +
      'Si la venta no se puede confirmar después de cobrar con tarjeta, el cargo se reversa y el mensaje de error lo dice.',
    acceso: 'sesion',
    cuerpo: nuevaVenta,
    ejemplos: {
      Efectivo: {
        lineas: [
          { producto_id: 2, cantidad: 2 },
          { producto_id: 27, cantidad: 0.455 },
        ],
        medio_pago: 'efectivo',
        recibido: 5000,
      },
      'Débito, con alcohol': { lineas: [{ producto_id: 25, cantidad: 6 }], medio_pago: 'debito', alcohol_confirmado: true },
    },
    status: 201,
    respuesta: r.Venta,
    ejemploRespuesta: venta,
    errores: [
      invalido('lineas', 'La venta no tiene productos'),
      e(400, 'cantidad_no_entera', 'Leche entera 1 L se vende por unidad'),
      e(400, 'alcohol_sin_confirmar', 'Confirma que el cliente es mayor de 18 años (Ley 19.925)'),
      e(400, 'pago_insuficiente', 'El monto recibido es menor que el total'),
      e(402, 'pago_rechazado', 'Tarjeta sin cupo'),
      noExiste('El producto 9999'),
      e(409, 'caja_cerrada', 'Abre la caja antes de vender'),
      e(
        502,
        'terminal_sin_respuesta',
        'No hubo respuesta del terminal de pago. Revisa en el terminal si el cobro pasó antes de reintentar',
      ),
      sinFolios,
    ],
  },
  {
    metodo: 'get',
    ruta: '/api/ventas',
    grupo: 'Ventas',
    resumen: 'Boletas de un día',
    acceso: 'admin',
    filtros: filtroDia,
    respuesta: z.array(r.VentaResumida),
    ejemploRespuesta: [
      {
        id: 136,
        folio: 136,
        creado_en: venta.creado_en,
        caja: 'caja-1',
        cajero: 'Camila Rojas',
        medio_pago: 'efectivo',
        a_cobrar: 3470,
        items: 2,
        estado: 'emitida',
        motivo_anulacion: null,
        nota_credito_folio: null,
      },
    ],
    errores: [fechaInvalida],
  },
  {
    metodo: 'get',
    ruta: '/api/ventas/ultima',
    grupo: 'Ventas',
    resumen: 'Última boleta de esta caja',
    descripcion: 'Para reimprimir (tecla F9).',
    acceso: 'sesion',
    respuesta: r.Venta,
    ejemploRespuesta: venta,
    errores: [noExiste('La última venta')],
  },
  {
    metodo: 'get',
    ruta: '/api/ventas/{id}',
    grupo: 'Ventas',
    resumen: 'Detalle de una venta',
    acceso: 'sesion',
    parametros: paramId,
    respuesta: r.Venta,
    ejemploRespuesta: venta,
    errores: [idInvalido, noExiste('La venta')],
  },
  {
    metodo: 'post',
    ruta: '/api/ventas/{id}/anular',
    grupo: 'Ventas',
    resumen: 'Anular una boleta con nota de crédito',
    descripcion:
      'Emite una nota de crédito (DTE 61) que referencia la boleta; la venta original no se modifica. El stock vuelve y la devolución se registra en el turno abierto.\n\n' +
      '`reembolso_estado: pendiente` significa que hay que devolver el dinero a mano.',
    acceso: 'admin',
    parametros: paramId,
    cuerpo: cuerpoAnular,
    ejemplos: { 'Cliente se arrepintió': { motivo: 'Cliente devolvió los productos' } },
    respuesta: r.Venta,
    ejemploRespuesta: {
      ...venta,
      estado: 'anulada',
      nota_credito_folio: 1,
      motivo_anulacion: 'Cliente devolvió los productos',
      anulada_en: '2026-12-29T15:20:00.000Z',
      monto_devuelto: 3470,
      reembolso_estado: 'hecho',
    },
    errores: [
      invalido('motivo', 'Indica el motivo'),
      noExiste('La venta'),
      e(409, 'ya_anulada', 'La boleta ya está anulada'),
      e(409, 'caja_cerrada', 'Abre la caja para anular: la devolución se registra en el turno abierto'),
      sinFolios,
    ],
  },

  // Reportes
  {
    metodo: 'get',
    ruta: '/api/reportes/dia',
    grupo: 'Reportes',
    resumen: 'Resumen de ventas de un día',
    descripcion: 'Las notas de crédito descuentan en el día en que se emiten: anular hoy una boleta de ayer no cambia el reporte de ayer.',
    acceso: 'admin',
    filtros: filtroDia,
    respuesta: r.ReporteDia,
    ejemploRespuesta: {
      ventas: 22,
      total: 131450,
      iva: 20988,
      anuladas: 0,
      ticket_promedio: 5975,
      por_medio: [
        { medio_pago: 'efectivo', ventas: 12, total: 74300 },
        { medio_pago: 'debito', ventas: 10, total: 57150 },
      ],
      mas_vendidos: [{ nombre: 'Queso mantecoso (kg)', cantidad: 1.834, total: 21990 }],
      por_hora: [{ hora: 9, total: 18450 }],
    },
    errores: [fechaInvalida],
  },
  {
    metodo: 'get',
    ruta: '/api/bitacora',
    grupo: 'Reportes',
    resumen: 'Bitácora de auditoría',
    descripcion: 'Quién hizo qué y cuándo, del más nuevo al más antiguo. Un trigger de PostgreSQL impide modificarla o borrarla.',
    acceso: 'admin',
    filtros: filtrosBitacora,
    respuesta: z.array(r.EntradaBitacora),
    ejemploRespuesta: [
      {
        id: 310,
        creado_en: venta.creado_en,
        caja: 'caja-1',
        accion: 'venta',
        entidad: 'venta',
        entidad_id: '136',
        detalle: { folio: 136, total: 3470, medio: 'efectivo' },
        usuario: 'Camila Rojas',
      },
    ],
    errores: [invalido('desde', 'Usa una fecha y hora ISO 8601')],
  },

  // Usuarios
  {
    metodo: 'get',
    ruta: '/api/usuarios',
    grupo: 'Usuarios',
    resumen: 'Listar usuarios',
    acceso: 'admin',
    respuesta: z.array(r.Usuario),
    ejemploRespuesta: [usuarioCamila],
  },
  {
    metodo: 'post',
    ruta: '/api/usuarios',
    grupo: 'Usuarios',
    resumen: 'Crear un usuario',
    acceso: 'admin',
    cuerpo: nuevoUsuario,
    ejemplos: { Cajero: { usuario: 'martina', nombre: 'Martina Díaz', rol: 'cajero', password: 'una-clave-larga' } },
    status: 201,
    respuesta: r.Usuario,
    ejemploRespuesta: { ...usuarioCamila, id: 5, usuario: 'martina', nombre: 'Martina Díaz' },
    errores: [invalido('usuario', 'Entre 3 y 32 letras minúsculas, números, punto, guion'), duplicado],
  },
  {
    metodo: 'patch',
    ruta: '/api/usuarios/{id}',
    grupo: 'Usuarios',
    resumen: 'Cambiar nombre, rol o estado',
    descripcion: 'Desactivar a alguien o cambiar su rol le cierra las sesiones abiertas.',
    acceso: 'admin',
    parametros: paramId,
    cuerpo: cambioUsuario,
    ejemplos: { Desactivar: { activo: false } },
    respuesta: r.Usuario,
    ejemploRespuesta: { ...usuarioCamila, activo: false },
    errores: [
      invalido('', 'No hay cambios'),
      e(400, 'auto_bloqueo', 'No puedes desactivarte ni quitarte el rol de administrador'),
      noExiste('El usuario'),
    ],
  },
  {
    metodo: 'post',
    ruta: '/api/usuarios/{id}/contrasena',
    grupo: 'Usuarios',
    resumen: 'Restablecer la contraseña de otra persona',
    descripcion: 'Desbloquea la cuenta y cierra sus sesiones.',
    acceso: 'admin',
    parametros: paramId,
    cuerpo: cuerpoContrasena,
    ejemplos: { 'Clave nueva': { password: 'otra-clave-larga' } },
    respuesta: r.Ok,
    ejemploRespuesta: { ok: true },
    errores: [invalido('password', 'La contraseña debe tener al menos 10 caracteres'), noExiste('El usuario')],
  },
  {
    metodo: 'post',
    ruta: '/api/usuarios/yo/contrasena',
    grupo: 'Usuarios',
    resumen: 'Cambiar la propia contraseña',
    acceso: 'sesion',
    cuerpo: cuerpoContrasenaPropia,
    ejemplos: { 'Clave nueva': { actual: 'demo-cajera-123', nueva: 'mi-clave-nueva-1' } },
    respuesta: r.Ok,
    ejemploRespuesta: { ok: true },
    errores: [
      invalido('nueva', 'La contraseña debe tener al menos 10 caracteres'),
      e(400, 'credenciales', 'La contraseña actual no es correcta'),
    ],
  },

  // Sistema
  {
    metodo: 'get',
    ruta: '/api/empresa',
    grupo: 'Sistema',
    resumen: 'Datos del almacén para la boleta',
    descripcion: 'También dice si la boleta y los pagos son reales o simulados.',
    acceso: 'sesion',
    respuesta: r.Empresa,
    ejemploRespuesta: {
      razon_social: 'Almacén La Esquina',
      rut: '76.123.456-7',
      giro: 'Venta al por menor de alimentos',
      direccion: 'Av. Ejemplo 1234',
      comuna: 'Ñuñoa',
      boleta: { proveedor: 'simulado', valida_ante_sii: false },
      pagos: { proveedor: 'simulado' },
    },
  },
  {
    metodo: 'get',
    ruta: '/api/salud',
    grupo: 'Sistema',
    resumen: 'Estado del servidor y la base',
    acceso: 'publico',
    respuesta: r.Ok,
    ejemploRespuesta: { ok: true },
  },
];
