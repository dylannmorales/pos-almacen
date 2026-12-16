# POS Almacén

Sistema de punto de venta para almacenes de barrio en Chile: venta con lector de código de barras, boleta electrónica válida ante el SII, pago con tarjeta en terminal integrado, caja con arqueo, inventario y bitácora de auditoría.

Corre en el PC del almacén (sigue vendiendo si se corta internet) y usa internet solo para emitir boletas y guardar respaldos.

> **Estado:** en desarrollo. La fase 1 (base del servidor, usuarios, productos y stock) está lista. La pantalla de venta, el hardware y la boleta electrónica vienen en las siguientes fases.

## Hoja de ruta

| Fase | Contenido | Estado |
| --- | --- | --- |
| 1. Base | Servidor, base de datos, usuarios con contraseña y roles, productos, stock, bitácora | Lista |
| 2. Venta y caja | Pantalla de venta para PC (teclas F1–F9), ventas, apertura y cierre de caja | Pendiente |
| 3. Hardware | Impresora térmica ESC/POS, cajón de dinero, terminal de pago integrado | Pendiente |
| 4. Boleta electrónica | Emisión vía proveedor autorizado por el SII, notas de crédito, cola sin internet | Pendiente |
| 5. Piloto | Una caja vendiendo en un almacén real, respaldos automáticos | Pendiente |

## Reglas chilenas que implementa

- **IVA 19%:** precios con IVA incluido; neto e IVA se desglosan de modo que siempre suman el total.
- **Redondeo del efectivo (Ley 20.956):** totales terminados en 1–5 bajan a la decena, 6–9 suben. Con tarjeta se cobra exacto.
- **Códigos EAN-13 y EAN-8:** se valida el dígito verificador, así un código mal leído se rechaza en vez de agregar otro producto.
- **Venta de alcohol (Ley 19.925):** los productos se marcan como alcohólicos para pedir confirmación de mayoría de edad en caja.
- **Productos pesables:** stock y venta por kilo con hasta 3 decimales; los productos por unidad solo aceptan cantidades enteras.

## Tecnología

- **TypeScript** en todo el proyecto, **Node.js 22**.
- **Fastify** para la API y **PostgreSQL 16** para los datos.
- **Zod** para validar cada entrada, **Argon2id** para contraseñas.
- **Vitest** con pruebas contra una base PostgreSQL real; **GitHub Actions** corre compilación, tipos, pruebas y auditoría de dependencias en cada cambio.

```
packages/core   Reglas de negocio sin dependencias: EAN, IVA, redondeo, totales
apps/server     API, base de datos, autenticación y bitácora
```

## Cómo correrlo

Requisitos: Node.js 22 y PostgreSQL 16 (o Docker).

```bash
docker compose up -d          # base de datos de desarrollo
cp .env.example .env          # y ajusta DATABASE_URL
npm install
npm run build
npm run migrar                # crea las tablas
npm run crear-admin -- ana "Ana Pérez"   # pide la contraseña sin mostrarla
npm run datos-demo            # opcional: productos de ejemplo
npm run dev                   # API en http://localhost:3000
```

Pruebas (necesitan una base vacía para pruebas; por defecto `postgres://pos:pos@localhost:5432/pos_test`, o define `DATABASE_URL_TEST`):

```bash
npm test
```

## API (fase 1)

| Método | Ruta | Quién | Para qué |
| --- | --- | --- | --- |
| POST | `/api/auth/login` | todos | Iniciar sesión |
| POST | `/api/auth/logout` | con sesión | Cerrar sesión |
| GET | `/api/auth/yo` | con sesión | Usuario actual |
| GET | `/api/productos?q=&stock_bajo=true` | con sesión | Buscar productos |
| GET | `/api/productos/codigo/:codigo` | con sesión | Producto escaneado |
| POST | `/api/productos` | admin | Crear producto (con stock inicial) |
| PATCH | `/api/productos/:id` | admin | Editar precio, nombre, mínimo, etc. |
| POST | `/api/productos/:id/stock` | admin | Ingreso de mercadería o ajuste con motivo |
| GET | `/api/productos/:id/movimientos` | admin | Historial de stock |
| GET/POST/PATCH | `/api/usuarios` | admin | Administrar usuarios |
| POST | `/api/usuarios/:id/contrasena` | admin | Restablecer contraseña |
| POST | `/api/usuarios/yo/contrasena` | con sesión | Cambiar la propia contraseña |
| GET | `/api/bitacora` | admin | Bitácora de auditoría |

## Seguridad

Ver [SECURITY.md](SECURITY.md).
