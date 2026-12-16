-- Turnos de caja, ventas y sus líneas.

CREATE TABLE turnos_caja (
  id                 serial PRIMARY KEY,
  caja               text NOT NULL,
  abierto_por        integer NOT NULL REFERENCES usuarios(id),
  abierto_en         timestamptz NOT NULL DEFAULT now(),
  fondo_inicial      integer NOT NULL CHECK (fondo_inicial >= 0),
  cerrado_por        integer REFERENCES usuarios(id),
  cerrado_en         timestamptz,
  efectivo_esperado  integer,
  efectivo_contado   integer CHECK (efectivo_contado >= 0),
  diferencia         integer,
  notas              text
);
-- Una caja solo puede tener un turno abierto a la vez.
CREATE UNIQUE INDEX turno_abierto_por_caja ON turnos_caja (caja) WHERE cerrado_en IS NULL;

CREATE SEQUENCE folio_boleta START 1;

CREATE TABLE ventas (
  id                   serial PRIMARY KEY,
  folio                integer NOT NULL UNIQUE,
  turno_id             integer NOT NULL REFERENCES turnos_caja(id),
  usuario_id           integer NOT NULL REFERENCES usuarios(id),
  caja                 text NOT NULL,
  creado_en            timestamptz NOT NULL DEFAULT now(),
  medio_pago           text NOT NULL CHECK (medio_pago IN ('efectivo', 'debito', 'credito', 'transferencia')),
  total                integer NOT NULL,
  neto                 integer NOT NULL,
  iva                  integer NOT NULL,
  ajuste_redondeo      integer NOT NULL DEFAULT 0,
  a_cobrar             integer NOT NULL,
  recibido             integer,
  vuelto               integer,
  codigo_autorizacion  text,
  alcohol_confirmado   boolean NOT NULL DEFAULT false,
  boleta_proveedor     text NOT NULL,
  boleta_estado        text NOT NULL,
  boleta_track_id      text,
  estado               text NOT NULL DEFAULT 'emitida' CHECK (estado IN ('emitida', 'anulada')),
  anulada_en           timestamptz,
  anulada_por          integer REFERENCES usuarios(id),
  motivo_anulacion     text
);
CREATE INDEX ventas_fecha ON ventas (creado_en);
CREATE INDEX ventas_turno ON ventas (turno_id);

CREATE TABLE venta_lineas (
  id               serial PRIMARY KEY,
  venta_id         integer NOT NULL REFERENCES ventas(id),
  producto_id      integer NOT NULL REFERENCES productos(id),
  codigo           text NOT NULL,
  nombre           text NOT NULL,
  precio_unitario  integer NOT NULL,
  cantidad         numeric(12,3) NOT NULL CHECK (cantidad > 0),
  subtotal         integer NOT NULL
);
CREATE INDEX venta_lineas_venta ON venta_lineas (venta_id);

-- El nombre del almacén y sus datos tributarios para la boleta.
CREATE TABLE empresa (
  id           integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  razon_social text NOT NULL,
  rut          text NOT NULL,
  giro         text NOT NULL,
  direccion    text NOT NULL,
  comuna       text NOT NULL
);
INSERT INTO empresa VALUES (1, 'Almacén de demostración', '76.000.000-0', 'Venta al por menor de alimentos', 'Calle de ejemplo 123', 'Santiago');
