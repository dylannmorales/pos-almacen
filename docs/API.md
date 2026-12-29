# API de POS Almacén

<!-- Generado con `npm run docs:api` desde apps/server/src/documentacion. No editar a mano. -->

Con el sistema corriendo (`npm run demo`), la misma documentación se puede navegar y **probar** en http://localhost:3000/api/docs. El documento OpenAPI 3.1 está en [openapi.json](openapi.json).

Los montos son enteros en pesos chilenos con IVA incluido, y las fechas van en UTC (ISO 8601). La sesión viaja en una cookie `httpOnly` que entrega el inicio de sesión:

```bash
curl -c sesion.txt -H 'Content-Type: application/json' \
  -d '{"usuario":"camila","password":"demo-cajera-123"}' http://localhost:3000/api/auth/login
curl -b sesion.txt http://localhost:3000/api/caja/actual
```

Todos los errores tienen la misma forma. `error` es un mensaje para mostrar en la caja y `codigo` es estable, para que un programa decida qué hacer:

```json
{
  "error": "La caja ya está abierta",
  "codigo": "caja_abierta"
}
```

Con `datos_invalidos` viene además `detalle`, con cada campo que está mal. Un error inesperado responde 500 con el código `interno`, sin detalles técnicos.

## Endpoints

**Sesión.** Entrar, salir y saber quién está usando la caja. La sesión viaja en la cookie `pos_sesion`, que JavaScript no puede leer.

| Endpoint | Para qué | Quién |
| --- | --- | --- |
| [`POST /api/auth/login`](#post-apiauthlogin) | Iniciar sesión | Cualquiera, sin sesión |
| [`POST /api/auth/logout`](#post-apiauthlogout) | Cerrar sesión | Cajero o administrador |
| [`GET /api/auth/yo`](#get-apiauthyo) | Usuario de la sesión | Cajero o administrador |

**Productos.** Catálogo y stock. Cada cambio de stock guarda quién, cuándo y por qué.

| Endpoint | Para qué | Quién |
| --- | --- | --- |
| [`GET /api/productos`](#get-apiproductos) | Buscar productos | Cajero o administrador |
| [`GET /api/productos/codigo/{codigo}`](#get-apiproductoscodigocodigo) | Producto por su código de barras | Cajero o administrador |
| [`POST /api/productos`](#post-apiproductos) | Crear un producto | Solo administrador |
| [`PATCH /api/productos/{id}`](#patch-apiproductosid) | Editar un producto | Solo administrador |
| [`POST /api/productos/{id}/stock`](#post-apiproductosidstock) | Ingresar mercadería o ajustar stock | Solo administrador |
| [`GET /api/productos/{id}/movimientos`](#get-apiproductosidmovimientos) | Historial de stock de un producto | Solo administrador |

**Caja.** Turnos: apertura con fondo inicial y cierre con arqueo.

| Endpoint | Para qué | Quién |
| --- | --- | --- |
| [`GET /api/caja/actual`](#get-apicajaactual) | Turno abierto y lo vendido hasta ahora | Cajero o administrador |
| [`POST /api/caja/abrir`](#post-apicajaabrir) | Abrir la caja | Cajero o administrador |
| [`POST /api/caja/cerrar`](#post-apicajacerrar) | Cerrar la caja con arqueo | Cajero o administrador |
| [`GET /api/caja/cierres`](#get-apicajacierres) | Últimos 30 cierres | Cajero o administrador |

**Ventas.** Vender, consultar boletas y anular con nota de crédito.

| Endpoint | Para qué | Quién |
| --- | --- | --- |
| [`POST /api/ventas`](#post-apiventas) | Registrar una venta | Cajero o administrador |
| [`GET /api/ventas`](#get-apiventas) | Boletas de un día | Solo administrador |
| [`GET /api/ventas/ultima`](#get-apiventasultima) | Última boleta de esta caja | Cajero o administrador |
| [`GET /api/ventas/{id}`](#get-apiventasid) | Detalle de una venta | Cajero o administrador |
| [`POST /api/ventas/{id}/anular`](#post-apiventasidanular) | Anular una boleta con nota de crédito | Solo administrador |

**Reportes.** Resumen del día y bitácora de auditoría.

| Endpoint | Para qué | Quién |
| --- | --- | --- |
| [`GET /api/reportes/dia`](#get-apireportesdia) | Resumen de ventas de un día | Solo administrador |
| [`GET /api/bitacora`](#get-apibitacora) | Bitácora de auditoría | Solo administrador |

**Usuarios.** Cajeros y administradores.

| Endpoint | Para qué | Quién |
| --- | --- | --- |
| [`GET /api/usuarios`](#get-apiusuarios) | Listar usuarios | Solo administrador |
| [`POST /api/usuarios`](#post-apiusuarios) | Crear un usuario | Solo administrador |
| [`PATCH /api/usuarios/{id}`](#patch-apiusuariosid) | Cambiar nombre, rol o estado | Solo administrador |
| [`POST /api/usuarios/{id}/contrasena`](#post-apiusuariosidcontrasena) | Restablecer la contraseña de otra persona | Solo administrador |
| [`POST /api/usuarios/yo/contrasena`](#post-apiusuariosyocontrasena) | Cambiar la propia contraseña | Cajero o administrador |

**Sistema.** Datos del almacén y estado del servidor.

| Endpoint | Para qué | Quién |
| --- | --- | --- |
| [`GET /api/empresa`](#get-apiempresa) | Datos del almacén para la boleta | Cajero o administrador |
| [`GET /api/salud`](#get-apisalud) | Estado del servidor y la base | Cualquiera, sin sesión |

## Sesión

### POST /api/auth/login

**Iniciar sesión.** Cualquiera, sin sesión.

Responde con la cookie `pos_sesion` (`httpOnly`, `SameSite=Strict`), y el navegador la envía sola en las siguientes peticiones.

Usuario inexistente, clave mala, cuenta desactivada y cuenta bloqueada responden **lo mismo**, para no revelar qué usuarios existen. Tras 5 fallos la cuenta se bloquea 15 minutos.

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `usuario` | texto | obligatorio; hasta 32 caracteres |
| `password` | texto | obligatorio; hasta 128 caracteres |

Ejemplo: Cajera de la demo

```json
{
  "usuario": "camila",
  "password": "demo-cajera-123"
}
```

Responde `200`

```json
{
  "id": 2,
  "usuario": "camila",
  "nombre": "Camila Rojas",
  "rol": "cajero"
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `password`, Demasiado pequeño: se esperaba que texto tuviera >=1 caracteres |
| 401 | `credenciales` | Usuario o contraseña incorrectos. Tras 5 intentos fallidos la cuenta se bloquea 15 minutos |
| 429 | `demasiados_intentos` | Demasiados intentos desde este equipo. Espera un minuto y vuelve a intentar |

### POST /api/auth/logout

**Cerrar sesión.** Cajero o administrador.

Responde `200`

```json
{
  "ok": true
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 401 | `no_autenticado` | Debes iniciar sesión |

### GET /api/auth/yo

**Usuario de la sesión.** Cajero o administrador.

Responde `200`

```json
{
  "id": 2,
  "usuario": "camila",
  "nombre": "Camila Rojas",
  "rol": "cajero",
  "caja": "caja-1"
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 401 | `no_autenticado` | Debes iniciar sesión |

## Productos

### GET /api/productos

**Buscar productos.** Cajero o administrador.

Busca en nombre, categoría y código. Sin filtros devuelve los productos activos por orden alfabético.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `q` | filtro | texto | opcional; hasta 60 caracteres |
| `stock_bajo` | filtro | `true`, `false` | opcional |
| `inactivos` | filtro | `true`, `false` | opcional |
| `limite` | filtro | entero | opcional; por defecto `100`; mínimo 1; máximo 500 |

Responde `200`

```json
[
  {
    "id": 2,
    "codigo": "7802000002014",
    "nombre": "Leche entera 1 L",
    "categoria": "Lácteos",
    "precio": 1190,
    "stock": 48,
    "stock_minimo": 12,
    "pesable": false,
    "es_alcohol": false,
    "activo": true,
    "stock_bajo": false
  }
]
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `limite`, Demasiado grande: se esperaba que número fuera <=500 |
| 401 | `no_autenticado` | Debes iniciar sesión |

### GET /api/productos/codigo/{codigo}

**Producto por su código de barras.** Cajero o administrador.

Valida el dígito verificador: un código mal leído da 400, y uno bien leído que no existe da 404.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `codigo` | ruta | texto | obligatorio |

Responde `200`

```json
{
  "id": 2,
  "codigo": "7802000002014",
  "nombre": "Leche entera 1 L",
  "categoria": "Lácteos",
  "precio": 1190,
  "stock": 48,
  "stock_minimo": 12,
  "pesable": false,
  "es_alcohol": false,
  "activo": true,
  "stock_bajo": false
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `codigo`, El dígito verificador del EAN-13 no calza |
| 404 | `no_encontrado` | El producto no existe |
| 401 | `no_autenticado` | Debes iniciar sesión |

### POST /api/productos

**Crear un producto.** Solo administrador.

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `codigo` | texto | obligatorio |
| `nombre` | texto | obligatorio; hasta 120 caracteres |
| `categoria` | texto | opcional; por defecto `"General"`; hasta 60 caracteres |
| `precio` | entero | obligatorio; mínimo 0; máximo 100.000.000 |
| `stock_minimo` | número | opcional; por defecto `0` |
| `pesable` | sí/no | opcional; por defecto `false` |
| `es_alcohol` | sí/no | opcional; por defecto `false` |
| `stock_inicial` | número | opcional; por defecto `0` |

Ejemplo: Por unidad

```json
{
  "codigo": "7801610001196",
  "nombre": "Bebida lima limón 1,5 L",
  "categoria": "Bebidas",
  "precio": 1790,
  "stock_inicial": 24
}
```

Ejemplo: Por kilo

```json
{
  "codigo": "TOMATE-KG",
  "nombre": "Tomate (kg)",
  "categoria": "Verduras",
  "precio": 1490,
  "pesable": true,
  "stock_inicial": 12.5
}
```

Responde `201`

```json
{
  "id": 29,
  "codigo": "7801610001196",
  "nombre": "Bebida lima limón 1,5 L",
  "categoria": "Bebidas",
  "precio": 1790,
  "stock": 24,
  "stock_minimo": 0,
  "pesable": false,
  "es_alcohol": false,
  "activo": true,
  "stock_bajo": false
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `precio`, Entrada inválida: se esperaba número, recibido indefinido |
| 400 | `cantidad_no_entera` | Este producto se vende por unidad: la cantidad debe ser entera |
| 409 | `duplicado` | Ya existe un registro con ese valor |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

### PATCH /api/productos/{id}

**Editar un producto.** Solo administrador.

Solo los campos enviados cambian. La bitácora guarda el valor anterior y el nuevo. Para dejar de vender un producto sin borrar su historia, usa `activo: false`.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `id` | ruta | entero | obligatorio; más de 0; máximo 2.147.483.647 |

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `nombre` | texto | opcional; hasta 120 caracteres |
| `categoria` | texto | opcional; hasta 60 caracteres |
| `precio` | entero | opcional; mínimo 0; máximo 100.000.000 |
| `stock_minimo` | número | opcional |
| `pesable` | sí/no | opcional |
| `es_alcohol` | sí/no | opcional |
| `activo` | sí/no | opcional |

Ejemplo: Cambiar el precio

```json
{
  "precio": 1250
}
```

Responde `200`

```json
{
  "id": 2,
  "codigo": "7802000002014",
  "nombre": "Leche entera 1 L",
  "categoria": "Lácteos",
  "precio": 1250,
  "stock": 48,
  "stock_minimo": 12,
  "pesable": false,
  "es_alcohol": false,
  "activo": true,
  "stock_bajo": false
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: No hay cambios |
| 404 | `no_encontrado` | El producto no existe |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

### POST /api/productos/{id}/stock

**Ingresar mercadería o ajustar stock.** Solo administrador.

Un `ingreso` suma. Un `ajuste` suma o descuenta (cantidad negativa) y exige un motivo: merma, vencido, conteo.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `id` | ruta | entero | obligatorio; más de 0; máximo 2.147.483.647 |

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `tipo` | `ingreso`, `ajuste` | obligatorio |
| `cantidad` | número | obligatorio |
| `motivo` | texto | opcional; hasta 200 caracteres |

Ejemplo: Llegó mercadería

```json
{
  "tipo": "ingreso",
  "cantidad": 24,
  "motivo": "Factura 1822"
}
```

Ejemplo: Producto vencido

```json
{
  "tipo": "ajuste",
  "cantidad": -2,
  "motivo": "Vencido"
}
```

Responde `201`

```json
{
  "id": 2,
  "codigo": "7802000002014",
  "nombre": "Leche entera 1 L",
  "categoria": "Lácteos",
  "precio": 1190,
  "stock": 72,
  "stock_minimo": 12,
  "pesable": false,
  "es_alcohol": false,
  "activo": true,
  "stock_bajo": false
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `cantidad`, La cantidad no puede ser cero |
| 400 | `cantidad_invalida` | Un ingreso debe ser positivo; usa un ajuste para descontar |
| 400 | `motivo_requerido` | Un ajuste de stock necesita un motivo (merma, vencido, conteo, etc.) |
| 400 | `cantidad_no_entera` | Este producto se vende por unidad: la cantidad debe ser entera |
| 404 | `no_encontrado` | El producto no existe |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

### GET /api/productos/{id}/movimientos

**Historial de stock de un producto.** Solo administrador.

Los últimos 200 movimientos, del más nuevo al más antiguo.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `id` | ruta | entero | obligatorio; más de 0; máximo 2.147.483.647 |

Responde `200`

```json
[
  {
    "id": 160,
    "tipo": "venta",
    "cantidad": -2,
    "stock_resultante": 46,
    "motivo": "Boleta 136",
    "creado_en": "2026-12-29T15:04:05.000Z",
    "usuario": "Camila Rojas"
  }
]
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `id`, Entrada inválida: se esperaba número, recibido NaN |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

## Caja

### GET /api/caja/actual

**Turno abierto y lo vendido hasta ahora.** Cajero o administrador.

Responde `200`

```json
{
  "turno": {
    "id": 6,
    "caja": "caja-1",
    "abierto_en": "2026-12-29T12:00:00.000Z",
    "abierto_por": "Camila Rojas",
    "fondo_inicial": 50000,
    "ventas": 2,
    "total_vendido": 7630,
    "efectivo_ventas": 6150,
    "por_medio": {
      "efectivo": 6150,
      "debito": 1480
    },
    "devoluciones": 0,
    "total_devuelto": 0,
    "efectivo_devuelto": 0,
    "efectivo_esperado": 56150
  }
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 401 | `no_autenticado` | Debes iniciar sesión |

### POST /api/caja/abrir

**Abrir la caja.** Cajero o administrador.

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `fondo_inicial` | entero | obligatorio; mínimo 0; máximo 100.000.000 |

Ejemplo: Con sencillo para dar vuelto

```json
{
  "fondo_inicial": 50000
}
```

Responde `201`

```json
{
  "turno": {
    "id": 6,
    "caja": "caja-1",
    "abierto_en": "2026-12-29T12:00:00.000Z",
    "abierto_por": "Camila Rojas",
    "fondo_inicial": 50000,
    "ventas": 0,
    "total_vendido": 0,
    "efectivo_ventas": 0,
    "por_medio": {},
    "devoluciones": 0,
    "total_devuelto": 0,
    "efectivo_devuelto": 0,
    "efectivo_esperado": 50000
  }
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `fondo_inicial`, Demasiado pequeño: se esperaba que número fuera >=0 |
| 409 | `caja_abierta` | La caja ya está abierta |
| 401 | `no_autenticado` | Debes iniciar sesión |

### POST /api/caja/cerrar

**Cerrar la caja con arqueo.** Cajero o administrador.

Compara el efectivo contado con el esperado y guarda los totales: lo que pase después no cambia un cierre. Espera a que terminen las ventas en curso.

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `efectivo_contado` | entero | obligatorio; mínimo 0; máximo 100.000.000 |
| `notas` | texto | opcional; hasta 300 caracteres |

Ejemplo: Faltan $150

```json
{
  "efectivo_contado": 56000,
  "notas": "Error al dar vuelto"
}
```

Responde `200`

```json
{
  "id": 6,
  "caja": "caja-1",
  "abierto_en": "2026-12-29T12:00:00.000Z",
  "abierto_por": "Camila Rojas",
  "fondo_inicial": 50000,
  "ventas": 2,
  "total_vendido": 7630,
  "efectivo_ventas": 6150,
  "por_medio": {
    "efectivo": 6150,
    "debito": 1480
  },
  "devoluciones": 0,
  "total_devuelto": 0,
  "efectivo_devuelto": 0,
  "efectivo_esperado": 56150,
  "efectivo_contado": 56000,
  "diferencia": -150
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `efectivo_contado`, Entrada inválida: se esperaba número, recibido indefinido |
| 409 | `caja_cerrada` | La caja no está abierta |
| 401 | `no_autenticado` | Debes iniciar sesión |

### GET /api/caja/cierres

**Últimos 30 cierres.** Cajero o administrador.

Responde `200`

```json
[
  {
    "id": 5,
    "caja": "caja-1",
    "abierto_en": "2026-12-28T12:00:00.000Z",
    "cerrado_en": "2026-12-28T23:00:00.000Z",
    "abierto_por": "Camila Rojas",
    "cerrado_por": "Camila Rojas",
    "fondo_inicial": 50000,
    "efectivo_esperado": 92340,
    "efectivo_contado": 92340,
    "diferencia": 0,
    "notas": null,
    "total_vendido": 121870,
    "total_devuelto": 0,
    "efectivo_devuelto": 0
  }
]
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 401 | `no_autenticado` | Debes iniciar sesión |

## Ventas

### POST /api/ventas

**Registrar una venta.** Cajero o administrador.

Los precios salen de la base: un precio enviado en el cuerpo se ignora. En efectivo se redondea según la Ley 20.956 y se calcula el vuelto; con tarjeta se cobra exacto en el terminal, sin ninguna transacción de la base abierta.

Si la venta no se puede confirmar después de cobrar con tarjeta, el cargo se reversa y el mensaje de error lo dice.

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `lineas` | lista de objeto | obligatorio |
| `lineas[].producto_id` | entero | obligatorio; más de 0 |
| `lineas[].cantidad` | número | obligatorio; más de 0; máximo 100.000 |
| `medio_pago` | `efectivo`, `debito`, `credito`, `transferencia` | obligatorio |
| `recibido` | entero | opcional; mínimo 0 |
| `alcohol_confirmado` | sí/no | opcional; por defecto `false` |

Ejemplo: Efectivo

```json
{
  "lineas": [
    {
      "producto_id": 2,
      "cantidad": 2
    },
    {
      "producto_id": 27,
      "cantidad": 0.455
    }
  ],
  "medio_pago": "efectivo",
  "recibido": 5000
}
```

Ejemplo: Débito, con alcohol

```json
{
  "lineas": [
    {
      "producto_id": 25,
      "cantidad": 6
    }
  ],
  "medio_pago": "debito",
  "alcohol_confirmado": true
}
```

Responde `201`

```json
{
  "id": 136,
  "folio": 136,
  "turno_id": 6,
  "usuario_id": 2,
  "caja": "caja-1",
  "cajero": "Camila Rojas",
  "creado_en": "2026-12-29T15:04:05.000Z",
  "medio_pago": "efectivo",
  "total": 3467,
  "neto": 2913,
  "iva": 554,
  "ajuste_redondeo": 3,
  "a_cobrar": 3470,
  "recibido": 5000,
  "vuelto": 1530,
  "codigo_autorizacion": null,
  "alcohol_confirmado": false,
  "estado": "emitida",
  "nota": null,
  "boleta_proveedor": "simulado",
  "boleta_estado": "simulada",
  "boleta_track_id": null,
  "nota_credito_folio": null,
  "motivo_anulacion": null,
  "anulada_en": null,
  "monto_devuelto": null,
  "reembolso_estado": null,
  "lineas": [
    {
      "producto_id": 2,
      "codigo": "7802000002014",
      "nombre": "Leche entera 1 L",
      "precio_unitario": 1190,
      "cantidad": 2,
      "subtotal": 2380
    },
    {
      "producto_id": 27,
      "codigo": "PAN-KG",
      "nombre": "Pan corriente (kg)",
      "precio_unitario": 2390,
      "cantidad": 0.455,
      "subtotal": 1087
    }
  ]
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `lineas`, La venta no tiene productos |
| 400 | `cantidad_no_entera` | Leche entera 1 L se vende por unidad |
| 400 | `alcohol_sin_confirmar` | Confirma que el cliente es mayor de 18 años (Ley 19.925) |
| 400 | `pago_insuficiente` | El monto recibido es menor que el total |
| 402 | `pago_rechazado` | Tarjeta sin cupo |
| 404 | `no_encontrado` | El producto 9999 no existe |
| 409 | `caja_cerrada` | Abre la caja antes de vender |
| 502 | `terminal_sin_respuesta` | No hubo respuesta del terminal de pago. Revisa en el terminal si el cobro pasó antes de reintentar |
| 503 | `sin_folios` | No quedan folios autorizados. Pide un CAF nuevo al SII |
| 401 | `no_autenticado` | Debes iniciar sesión |

### GET /api/ventas

**Boletas de un día.** Solo administrador.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `fecha` | filtro | fecha AAAA-MM-DD | opcional |

Responde `200`

```json
[
  {
    "id": 136,
    "folio": 136,
    "creado_en": "2026-12-29T15:04:05.000Z",
    "caja": "caja-1",
    "cajero": "Camila Rojas",
    "medio_pago": "efectivo",
    "a_cobrar": 3470,
    "items": 2,
    "estado": "emitida",
    "motivo_anulacion": null,
    "nota_credito_folio": null
  }
]
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `fecha`, Usa una fecha real con formato AAAA-MM-DD |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

### GET /api/ventas/ultima

**Última boleta de esta caja.** Cajero o administrador.

Para reimprimir (tecla F9).

Responde `200`

```json
{
  "id": 136,
  "folio": 136,
  "turno_id": 6,
  "usuario_id": 2,
  "caja": "caja-1",
  "cajero": "Camila Rojas",
  "creado_en": "2026-12-29T15:04:05.000Z",
  "medio_pago": "efectivo",
  "total": 3467,
  "neto": 2913,
  "iva": 554,
  "ajuste_redondeo": 3,
  "a_cobrar": 3470,
  "recibido": 5000,
  "vuelto": 1530,
  "codigo_autorizacion": null,
  "alcohol_confirmado": false,
  "estado": "emitida",
  "nota": null,
  "boleta_proveedor": "simulado",
  "boleta_estado": "simulada",
  "boleta_track_id": null,
  "nota_credito_folio": null,
  "motivo_anulacion": null,
  "anulada_en": null,
  "monto_devuelto": null,
  "reembolso_estado": null,
  "lineas": [
    {
      "producto_id": 2,
      "codigo": "7802000002014",
      "nombre": "Leche entera 1 L",
      "precio_unitario": 1190,
      "cantidad": 2,
      "subtotal": 2380
    },
    {
      "producto_id": 27,
      "codigo": "PAN-KG",
      "nombre": "Pan corriente (kg)",
      "precio_unitario": 2390,
      "cantidad": 0.455,
      "subtotal": 1087
    }
  ]
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 404 | `no_encontrado` | La última venta no existe |
| 401 | `no_autenticado` | Debes iniciar sesión |

### GET /api/ventas/{id}

**Detalle de una venta.** Cajero o administrador.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `id` | ruta | entero | obligatorio; más de 0; máximo 2.147.483.647 |

Responde `200`

```json
{
  "id": 136,
  "folio": 136,
  "turno_id": 6,
  "usuario_id": 2,
  "caja": "caja-1",
  "cajero": "Camila Rojas",
  "creado_en": "2026-12-29T15:04:05.000Z",
  "medio_pago": "efectivo",
  "total": 3467,
  "neto": 2913,
  "iva": 554,
  "ajuste_redondeo": 3,
  "a_cobrar": 3470,
  "recibido": 5000,
  "vuelto": 1530,
  "codigo_autorizacion": null,
  "alcohol_confirmado": false,
  "estado": "emitida",
  "nota": null,
  "boleta_proveedor": "simulado",
  "boleta_estado": "simulada",
  "boleta_track_id": null,
  "nota_credito_folio": null,
  "motivo_anulacion": null,
  "anulada_en": null,
  "monto_devuelto": null,
  "reembolso_estado": null,
  "lineas": [
    {
      "producto_id": 2,
      "codigo": "7802000002014",
      "nombre": "Leche entera 1 L",
      "precio_unitario": 1190,
      "cantidad": 2,
      "subtotal": 2380
    },
    {
      "producto_id": 27,
      "codigo": "PAN-KG",
      "nombre": "Pan corriente (kg)",
      "precio_unitario": 2390,
      "cantidad": 0.455,
      "subtotal": 1087
    }
  ]
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `id`, Entrada inválida: se esperaba número, recibido NaN |
| 404 | `no_encontrado` | La venta no existe |
| 401 | `no_autenticado` | Debes iniciar sesión |

### POST /api/ventas/{id}/anular

**Anular una boleta con nota de crédito.** Solo administrador.

Emite una nota de crédito (DTE 61) que referencia la boleta; la venta original no se modifica. El stock vuelve y la devolución se registra en el turno abierto.

`reembolso_estado: pendiente` significa que hay que devolver el dinero a mano.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `id` | ruta | entero | obligatorio; más de 0; máximo 2.147.483.647 |

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `motivo` | texto | obligatorio; desde 3 caracteres; hasta 200 caracteres |

Ejemplo: Cliente se arrepintió

```json
{
  "motivo": "Cliente devolvió los productos"
}
```

Responde `200`

```json
{
  "id": 136,
  "folio": 136,
  "turno_id": 6,
  "usuario_id": 2,
  "caja": "caja-1",
  "cajero": "Camila Rojas",
  "creado_en": "2026-12-29T15:04:05.000Z",
  "medio_pago": "efectivo",
  "total": 3467,
  "neto": 2913,
  "iva": 554,
  "ajuste_redondeo": 3,
  "a_cobrar": 3470,
  "recibido": 5000,
  "vuelto": 1530,
  "codigo_autorizacion": null,
  "alcohol_confirmado": false,
  "estado": "anulada",
  "nota": null,
  "boleta_proveedor": "simulado",
  "boleta_estado": "simulada",
  "boleta_track_id": null,
  "nota_credito_folio": 1,
  "motivo_anulacion": "Cliente devolvió los productos",
  "anulada_en": "2026-12-29T15:20:00.000Z",
  "monto_devuelto": 3470,
  "reembolso_estado": "hecho",
  "lineas": [
    {
      "producto_id": 2,
      "codigo": "7802000002014",
      "nombre": "Leche entera 1 L",
      "precio_unitario": 1190,
      "cantidad": 2,
      "subtotal": 2380
    },
    {
      "producto_id": 27,
      "codigo": "PAN-KG",
      "nombre": "Pan corriente (kg)",
      "precio_unitario": 2390,
      "cantidad": 0.455,
      "subtotal": 1087
    }
  ]
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `motivo`, Indica el motivo |
| 404 | `no_encontrado` | La venta no existe |
| 409 | `ya_anulada` | La boleta ya está anulada |
| 409 | `caja_cerrada` | Abre la caja para anular: la devolución se registra en el turno abierto |
| 503 | `sin_folios` | No quedan folios autorizados. Pide un CAF nuevo al SII |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

## Reportes

### GET /api/reportes/dia

**Resumen de ventas de un día.** Solo administrador.

Las notas de crédito descuentan en el día en que se emiten: anular hoy una boleta de ayer no cambia el reporte de ayer.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `fecha` | filtro | fecha AAAA-MM-DD | opcional |

Responde `200`

```json
{
  "ventas": 22,
  "total": 131450,
  "iva": 20988,
  "anuladas": 0,
  "ticket_promedio": 5975,
  "por_medio": [
    {
      "medio_pago": "efectivo",
      "ventas": 12,
      "total": 74300
    },
    {
      "medio_pago": "debito",
      "ventas": 10,
      "total": 57150
    }
  ],
  "mas_vendidos": [
    {
      "nombre": "Queso mantecoso (kg)",
      "cantidad": 1.834,
      "total": 21990
    }
  ],
  "por_hora": [
    {
      "hora": 9,
      "total": 18450
    }
  ]
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `fecha`, Usa una fecha real con formato AAAA-MM-DD |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

### GET /api/bitacora

**Bitácora de auditoría.** Solo administrador.

Quién hizo qué y cuándo, del más nuevo al más antiguo. Un trigger de PostgreSQL impide modificarla o borrarla.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `desde` | filtro | fecha y hora ISO 8601 | opcional |
| `hasta` | filtro | fecha y hora ISO 8601 | opcional |
| `accion` | filtro | texto | opcional; hasta 60 caracteres |
| `limite` | filtro | entero | opcional; por defecto `200`; mínimo 1; máximo 1.000 |

Responde `200`

```json
[
  {
    "id": 310,
    "creado_en": "2026-12-29T15:04:05.000Z",
    "caja": "caja-1",
    "accion": "venta",
    "entidad": "venta",
    "entidad_id": "136",
    "detalle": {
      "folio": 136,
      "total": 3470,
      "medio": "efectivo"
    },
    "usuario": "Camila Rojas"
  }
]
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `desde`, Usa una fecha y hora ISO 8601 |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

## Usuarios

### GET /api/usuarios

**Listar usuarios.** Solo administrador.

Responde `200`

```json
[
  {
    "id": 2,
    "usuario": "camila",
    "nombre": "Camila Rojas",
    "rol": "cajero",
    "activo": true,
    "bloqueado": false,
    "creado_en": "2026-12-01T12:00:00.000Z"
  }
]
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

### POST /api/usuarios

**Crear un usuario.** Solo administrador.

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `usuario` | texto | obligatorio |
| `nombre` | texto | obligatorio; hasta 80 caracteres |
| `rol` | `cajero`, `admin` | obligatorio |
| `password` | texto | obligatorio |

Ejemplo: Cajero

```json
{
  "usuario": "martina",
  "nombre": "Martina Díaz",
  "rol": "cajero",
  "password": "una-clave-larga"
}
```

Responde `201`

```json
{
  "id": 5,
  "usuario": "martina",
  "nombre": "Martina Díaz",
  "rol": "cajero",
  "activo": true,
  "bloqueado": false,
  "creado_en": "2026-12-01T12:00:00.000Z"
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `usuario`, Entre 3 y 32 letras minúsculas, números, punto, guion |
| 409 | `duplicado` | Ya existe un registro con ese valor |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

### PATCH /api/usuarios/{id}

**Cambiar nombre, rol o estado.** Solo administrador.

Desactivar a alguien o cambiar su rol le cierra las sesiones abiertas.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `id` | ruta | entero | obligatorio; más de 0; máximo 2.147.483.647 |

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `nombre` | texto | opcional; hasta 80 caracteres |
| `rol` | `cajero`, `admin` | opcional |
| `activo` | sí/no | opcional |

Ejemplo: Desactivar

```json
{
  "activo": false
}
```

Responde `200`

```json
{
  "id": 2,
  "usuario": "camila",
  "nombre": "Camila Rojas",
  "rol": "cajero",
  "activo": false,
  "bloqueado": false,
  "creado_en": "2026-12-01T12:00:00.000Z"
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: No hay cambios |
| 400 | `auto_bloqueo` | No puedes desactivarte ni quitarte el rol de administrador |
| 404 | `no_encontrado` | El usuario no existe |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

### POST /api/usuarios/{id}/contrasena

**Restablecer la contraseña de otra persona.** Solo administrador.

Desbloquea la cuenta y cierra sus sesiones.

| Parámetro | Dónde | Tipo | Reglas |
| --- | --- | --- | --- |
| `id` | ruta | entero | obligatorio; más de 0; máximo 2.147.483.647 |

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `password` | texto | obligatorio |

Ejemplo: Clave nueva

```json
{
  "password": "otra-clave-larga"
}
```

Responde `200`

```json
{
  "ok": true
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `password`, La contraseña debe tener al menos 10 caracteres |
| 404 | `no_encontrado` | El usuario no existe |
| 401 | `no_autenticado` | Debes iniciar sesión |
| 403 | `prohibido` | No tienes permiso para esta acción |

### POST /api/usuarios/yo/contrasena

**Cambiar la propia contraseña.** Cajero o administrador.

| Campo | Tipo | Reglas |
| --- | --- | --- |
| `actual` | texto | obligatorio; hasta 128 caracteres |
| `nueva` | texto | obligatorio |

Ejemplo: Clave nueva

```json
{
  "actual": "demo-cajera-123",
  "nueva": "mi-clave-nueva-1"
}
```

Responde `200`

```json
{
  "ok": true
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 400 | `datos_invalidos` | Datos inválidos: `nueva`, La contraseña debe tener al menos 10 caracteres |
| 400 | `credenciales` | La contraseña actual no es correcta |
| 401 | `no_autenticado` | Debes iniciar sesión |

## Sistema

### GET /api/empresa

**Datos del almacén para la boleta.** Cajero o administrador.

También dice si la boleta y los pagos son reales o simulados.

Responde `200`

```json
{
  "razon_social": "Almacén La Esquina",
  "rut": "76.123.456-7",
  "giro": "Venta al por menor de alimentos",
  "direccion": "Av. Ejemplo 1234",
  "comuna": "Ñuñoa",
  "boleta": {
    "proveedor": "simulado",
    "valida_ante_sii": false
  },
  "pagos": {
    "proveedor": "simulado"
  }
}
```

| Error | Código | Ejemplo de mensaje |
| --- | --- | --- |
| 401 | `no_autenticado` | Debes iniciar sesión |

### GET /api/salud

**Estado del servidor y la base.** Cualquiera, sin sesión.

Responde `200`

```json
{
  "ok": true
}
```
