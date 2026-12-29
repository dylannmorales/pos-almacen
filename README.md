# POS Almacén

[![CI](https://github.com/dylannmorales/pos-almacen/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/dylannmorales/pos-almacen/actions/workflows/ci.yml)
[![Cobertura](https://raw.githubusercontent.com/dylannmorales/pos-almacen/insignias/cobertura.svg)](#pruebas)

Sistema de punto de venta para almacenes de barrio en Chile: venta con lector de código de barras, caja con arqueo, inventario, reportes y bitácora de auditoría. La boleta electrónica y el pago con tarjeta están **simulados**.

Está pensado para correr en el PC del almacén y seguir vendiendo aunque se corte internet.

> **Proyecto de portafolio.** No está en uso en un almacén real. Venta, caja, inventario, reportes y bitácora funcionan completos sobre un servidor con PostgreSQL. La emisión de boletas ante el SII y el cobro con terminal son simulados, y no hay conexión con impresora, porque exigen contratos, credenciales y equipos de un almacén real. Las boletas que muestra no tienen validez tributaria.

![Una venta completa: escanear, cobrar en efectivo y boleta](docs/venta.gif)

![Pantalla de venta](docs/capturas/01-venta.png)

| Cobro con redondeo y vuelto | Boleta |
| --- | --- |
| ![Cobro](docs/capturas/03-cobrar.png) | ![Boleta](docs/capturas/04-boleta.png) |
| **Reportes del día** | **Caja con arqueo** |
| ![Reportes](docs/capturas/06-reportes.png) | ![Caja](docs/capturas/08-caja.png) |

Más capturas en [docs/capturas](docs/capturas).

## Decisiones técnicas

| Decisión | Por qué |
| --- | --- |
| **Servidor local en el PC del almacén**, no en la nube | Un almacén no puede dejar de vender porque se cayó internet. Internet solo haría falta para enviar las boletas al SII, hoy simulado. |
| **TypeScript de punta a punta** (Node.js, Fastify, React) | Un solo lenguaje y tipos compartidos entre la API y la pantalla. Las reglas de negocio viven en `packages/core`, sin dependencias, y se prueban aisladas. |
| **PostgreSQL** con migraciones SQL propias | Transacciones, restricciones y triggers hacen cumplir las reglas en la base, no solo en el código: por ejemplo, la bitácora no se puede editar ni borrar. El stock sí puede quedar negativo a propósito, porque un error de inventario no debe impedir vender. |
| **La venta en tres pasos:** pendiente, cobro, confirmación | El cobro con tarjeta puede tardar y fallar, así que nunca ocurre con una transacción abierta. Si la confirmación falla después de cobrar, el cargo se reversa y queda registrado. [Detalle](#cómo-se-hace-una-venta). |
| **Bandeja de salida al SII** con reintentos | La venta se completa aunque no haya internet (modo contingencia) y la boleta se envía después (hoy, al emisor simulado). El folio se toma dentro de la transacción, así no quedan saltos. |
| **Anular emite una nota de crédito** (DTE 61) | La venta original nunca se modifica, como exige el SII, y la devolución entra en la caja abierta: un cierre de caja ya hecho no cambia. |
| **Servicios externos detrás de interfaces** (`EmisorBoletas`, `ProcesadorPagos`) | Hoy usan versiones simuladas. Conectar un proveedor SII real o un terminal Transbank/Getnet es agregar una implementación y cambiar una variable de entorno, sin tocar la venta. |
| **Seguridad desde el inicio** | Contraseñas con Argon2id (parámetros OWASP), bloqueo tras intentos fallidos, sesiones con cookie `httpOnly` y solo su hash en la base, validación de cada entrada con Zod y precios siempre leídos de la base. [SECURITY.md](SECURITY.md). |
| **Reglas chilenas con pruebas** | IVA 19%, redondeo del efectivo (Ley 20.956) y dígito verificador EAN tienen pruebas unitarias; la API tiene pruebas de integración contra una base real. |
| **Reportes por rango de fechas**, no por fecha convertida | Con 300.000 ventas, los reportes pasaron de 347 ms a 6 ms sin agregar índices. [El caso completo, con `EXPLAIN ANALYZE`](docs/OPTIMIZACION.md). |
| **CI con dos bases**: PostgreSQL 16 y PGlite | GitHub Actions revisa el código con ESLint y Prettier, compila, corre las pruebas en PostgreSQL y en PGlite (la base integrada de la demo), hace una venta completa en un navegador y audita dependencias en cada cambio. Así la demo sin Docker usa exactamente el mismo código. |

## Hoja de ruta

| Fase | Contenido | Estado |
| --- | --- | --- |
| 1. Base | Servidor, base de datos, usuarios con contraseña y roles, productos, stock, bitácora | Lista |
| 2. Venta y caja | Pantalla de venta para PC (teclas F1–F9), ventas, apertura y cierre de caja, reportes, usuarios | Lista |
| 3. Hardware | Impresora térmica ESC/POS, cajón de dinero, terminal de pago (Transbank o Getnet) | No incluida: requiere equipos y contrato. El pago con tarjeta está simulado |
| 4. Boleta electrónica | Emisión ante el SII con un proveedor autorizado | Simulada: folios, notas de crédito y cola de envío sin internet ya funcionan; falta el proveedor |
| 5. Uso real | Una caja vendiendo en un almacén, respaldos automáticos | No incluida |

### Qué faltaría para usarlo en un almacén real

La venta no cambiaría: cada servicio externo está detrás de una interfaz y se elige con una variable de entorno. Habría que escribir la implementación real de cada uno y contar con:

- **Boleta electrónica:** contratar un [proveedor autorizado por el SII](https://www.sii.cl/servicios_online/3785-proveedores_autorizados_be.html) e inscribirse como emisor. Se escribe su conector y se configuran su URL y clave de API.
- **Pago con tarjeta:** pedir a Transbank o Getnet un terminal integrado conectado por USB o serial al PC de la caja.
- **Impresora y cajón:** impresora térmica de 80 mm compatible con ESC/POS; el cajón se conecta a la impresora.

## Cómo se hace una venta

1. **Pendiente:** se registra la venta con los precios de la base, sin folio y sin tocar el stock.
2. **Cobro:** con tarjeta, el terminal cobra sin ninguna transacción de la base abierta (el cliente puede tardar lo que quiera).
3. **Confirmación:** en una transacción se toma el folio, se descuenta el stock y se anota en la bitácora. Si este paso falla después de cobrar, el cargo se reversa en el terminal y queda registrado.
4. **Envío al SII:** la boleta queda en una bandeja de salida y se envía después de confirmar. Si no hay internet, la venta igual se completa y el envío se reintenta cada minuto.

Los folios salen de un contador por tipo de documento dentro de la transacción: si algo falla, el folio vuelve y no quedan saltos. Anular una boleta emite una **nota de crédito** que la referencia, sin modificar la venta; la devolución se registra en la caja abierta, así un cierre ya hecho nunca cambia.

## Reglas chilenas que implementa

- **IVA 19%:** precios con IVA incluido; neto e IVA se desglosan de modo que siempre suman el total.
- **Redondeo del efectivo (Ley 20.956):** totales terminados en 1–5 bajan a la decena, 6–9 suben. Con tarjeta se cobra exacto.
- **Códigos EAN-13 y EAN-8:** se valida el dígito verificador, así un código mal leído se rechaza en vez de agregar otro producto.
- **Venta de alcohol (Ley 19.925):** los productos se marcan como alcohólicos para pedir confirmación de mayoría de edad en caja. Se confirma con F10 o con el botón: el lector termina cada escaneo con Enter, así que Enter no sirve, o escanear otro producto se saltaría el control.
- **Productos pesables:** stock y venta por kilo con hasta 3 decimales; los productos por unidad solo aceptan cantidades enteras.

## Tecnología

- **TypeScript** en todo el proyecto, **Node.js 22**.
- **Fastify** para la API, **PostgreSQL 16** para los datos (PGlite, PostgreSQL integrado, para la demostración) y **React** con **Vite** para la pantalla.
- **Zod** para validar cada entrada, **Argon2id** para contraseñas.
- **Vitest** y **Testing Library** para las pruebas, con una base PostgreSQL real; **Playwright** para la venta completa en el navegador; **ESLint** (con reglas de tipos) y **Prettier** para el código.

```
packages/core   Reglas de negocio sin dependencias: EAN, IVA, redondeo, totales
apps/server     API, base de datos, autenticación, bitácora y servicios externos
apps/web        Pantalla para PC en React: venta, productos, caja, reportes, usuarios
```

## Cómo correrlo

Hay dos formas de probarlo, con los mismos datos de ejemplo: sin instalar nada más que Node.js, o con Docker.

### Probarlo en cualquier PC (Windows, Mac o Linux), sin Docker

Solo necesita **Node.js 22 o más nuevo**. La demostración trae PostgreSQL integrado ([PGlite](https://pglite.dev)), así que no hay que instalar una base de datos.

1. Instala Node.js desde https://nodejs.org (versión LTS) con las opciones por defecto.
2. Descarga el proyecto: botón verde **Code → Download ZIP** en GitHub y descomprímelo (o `git clone`).
3. Abre la carpeta del proyecto, escribe `cmd` en la barra de direcciones del Explorador y presiona Enter.
4. En esa ventana:

```bash
npm install
npm run demo
```

5. Abre http://localhost:3000 en el navegador e ingresa con uno de los usuarios de ejemplo:

| Usuario | Contraseña | Rol |
| --- | --- | --- |
| `camila` | `demo-cajera-123` | Cajera: vende, abre y cierra caja |
| `jorge` | `demo-admin-123` | Administrador: además productos, stock, reportes, anulaciones y usuarios |

Para cerrar, `Ctrl + C` en la ventana. Los datos quedan en la carpeta `.demo-db` y siguen ahí la próxima vez; `npm run demo -- --reiniciar` vuelve a cargar el almacén de ejemplo desde cero. La demo solo se abre en ese PC, no en la red. Si el puerto 3000 está ocupado: `set PORT=3001` (Windows) antes de `npm run demo`.

### Probarlo con Docker (o PostgreSQL instalado)

Requisitos: Node.js 22 y Docker, o PostgreSQL 16 instalado en el PC.

```bash
docker compose up -d          # base de datos de desarrollo
cp .env.example .env          # y ajusta DATABASE_URL si hace falta
npm install
npm run demo:postgres         # compila, carga el almacén de ejemplo y abre el servidor
```

`npm run datos-demo` borra la base y la vuelve a llenar; se niega a correr con `NODE_ENV=production`. Para regenerar las capturas: `npm run capturas`, y el GIF de la venta: `npm run gif` (usan Chrome; indica su ruta con la variable `CHROME`, y el GIF necesita ffmpeg).

### Instalarlo en un almacén

```bash
npm install && npm run build
npm run migrar
npm run crear-admin -- ana "Ana Pérez"   # pide la contraseña sin mostrarla
npm start                                # pantalla y API en http://<ip-del-pc>:3000
```

### Desarrollo

`npm run dev` levanta la API con recarga automática y `npm run dev:web` la pantalla en http://localhost:5173.

`npm run lint` revisa el código y `npm run formato` lo ordena.

### Pruebas

| Nivel | Qué prueba | Comando |
| --- | --- | --- |
| Reglas | IVA, redondeo, códigos EAN y totales, sin base de datos | `npx vitest run --project @pos/core` |
| API | Cada regla del servidor contra una base PostgreSQL real, incluidos pagos que fallan e internet caído | `npx vitest run --project @pos/server` |
| Pantalla | Las vistas de React usadas como una persona: escanear, teclas F1 a F9, cobrar, errores del servidor | `npx vitest run --project web` |
| Punta a punta | Una venta completa en un navegador real, solo con lector y teclado, y su anulación | `npm run e2e` |

`npm test` corre los tres primeros niveles y `npm run cobertura` además mide la cobertura: el CI falla si baja del 90% de las líneas.

Las pruebas de la API necesitan una base vacía. Por defecto usan `postgres://pos:pos@localhost:5432/pos_test`; con la variable `DATABASE_URL_TEST=pglite://` corren con PostgreSQL integrado, sin instalar nada.

La prueba de punta a punta necesita `npm run build` antes y un navegador. Para usar el que ya está en el PC, define `E2E_CANAL=msedge` (Edge) o `E2E_CANAL=chrome`; si no, `npx playwright install chromium` descarga uno.

## API

28 endpoints documentados con ejemplos, permisos y cada error posible: **[docs/API.md](docs/API.md)**.

Con la demo corriendo, http://localhost:3000/api/docs muestra lo mismo en Swagger y permite probar cada llamada contra el almacén de ejemplo.

![Documentación de la API en Swagger](docs/capturas/10-api.png)

La documentación no se puede desactualizar sin que el CI lo note: los cuerpos de entrada salen de los mismos esquemas de Zod que validan cada petición, y [una prueba de contrato](apps/server/test/contrato.test.ts) hace cada llamada contra el servidor real y comprueba que la respuesta y los errores sean los documentados. Tras cambiar un endpoint, `npm run docs:api` regenera los archivos.

## Seguridad

Ver [SECURITY.md](SECURITY.md).

## Licencia

[MIT](LICENSE) © 2026 Dylann Morales. Puedes usar, modificar y compartir el código si mantienes el aviso de autoría.
