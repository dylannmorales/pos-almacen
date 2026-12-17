-- Venta en dos pasos, folios sin saltos, notas de crédito y cierres de caja que no cambian.

-- Folios: un contador por tipo de documento (39 boleta electrónica, 61 nota de crédito).
-- A diferencia de una SEQUENCE, si la transacción se deshace el folio vuelve: no quedan saltos.
-- Con un emisor real, siguiente/hasta corresponden al rango del CAF autorizado por el SII.
CREATE TABLE folios (
  tipo_dte  integer PRIMARY KEY CHECK (tipo_dte IN (39, 61)),
  siguiente integer NOT NULL CHECK (siguiente > 0),
  hasta     integer NOT NULL,
  CHECK (siguiente <= hasta + 1)
);

-- Una venta se registra primero como 'pendiente' (sin folio ni stock) y se confirma como
-- 'emitida' después del pago. Si el pago o la confirmación fallan, queda 'fallida' con su nota.
ALTER TABLE ventas ALTER COLUMN folio DROP NOT NULL;
ALTER TABLE ventas ADD COLUMN nota text;

-- Notas de crédito (DTE 61): la anulación de una boleta es un documento nuevo, la venta no se modifica.
CREATE TABLE notas_credito (
  id               serial PRIMARY KEY,
  folio            integer NOT NULL UNIQUE,
  venta_id         integer NOT NULL UNIQUE REFERENCES ventas(id),
  -- Turno en que se devolvió el dinero (el abierto al anular), no el de la venta.
  turno_id         integer NOT NULL REFERENCES turnos_caja(id),
  usuario_id       integer NOT NULL REFERENCES usuarios(id),
  caja             text NOT NULL,
  creado_en        timestamptz NOT NULL DEFAULT now(),
  medio_pago       text NOT NULL,
  total            integer NOT NULL,
  neto             integer NOT NULL,
  iva              integer NOT NULL,
  -- Lo que se devuelve al cliente: lo que pagó (con el redondeo del efectivo).
  monto_devuelto   integer NOT NULL CHECK (monto_devuelto >= 0),
  motivo           text NOT NULL,
  -- efectivo: sale del cajón; tarjeta: reversa en el terminal; 'pendiente' si hay que hacerlo a mano.
  reembolso_estado text NOT NULL CHECK (reembolso_estado IN ('hecho', 'pendiente'))
);
CREATE INDEX notas_credito_turno ON notas_credito (turno_id);
CREATE INDEX notas_credito_fecha ON notas_credito (creado_en);

-- Bandeja de salida al SII: cada documento emitido espera aquí su envío. Si no hay internet,
-- la venta igual se completa y el documento se envía después (modo contingencia).
CREATE TABLE envios_sii (
  id               serial PRIMARY KEY,
  tipo_dte         integer NOT NULL CHECK (tipo_dte IN (39, 61)),
  folio            integer NOT NULL,
  venta_id         integer REFERENCES ventas(id),
  nota_credito_id  integer REFERENCES notas_credito(id),
  estado           text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'simulada', 'aceptada', 'rechazada')),
  track_id         text,
  intentos         integer NOT NULL DEFAULT 0,
  ultimo_error     text,
  tomado_en        timestamptz,
  creado_en        timestamptz NOT NULL DEFAULT now(),
  enviado_en       timestamptz,
  UNIQUE (tipo_dte, folio),
  CHECK ((venta_id IS NULL) <> (nota_credito_id IS NULL))
);
CREATE UNIQUE INDEX envios_sii_venta ON envios_sii (venta_id) WHERE venta_id IS NOT NULL;
CREATE INDEX envios_sii_pendientes ON envios_sii (id) WHERE estado = 'pendiente';

-- Al cerrar la caja se guardan sus totales: anular después una venta de ese turno no cambia el cierre.
ALTER TABLE turnos_caja ADD COLUMN total_vendido integer;
ALTER TABLE turnos_caja ADD COLUMN total_devuelto integer;
ALTER TABLE turnos_caja ADD COLUMN efectivo_devuelto integer;

-- Datos existentes: cada venta anulada pasa a tener su nota de crédito, y cada boleta su envío.
INSERT INTO notas_credito (folio, venta_id, turno_id, usuario_id, caja, creado_en, medio_pago, total, neto, iva,
                           monto_devuelto, motivo, reembolso_estado)
SELECT row_number() OVER (ORDER BY anulada_en, id), id, turno_id, coalesce(anulada_por, usuario_id), caja,
       coalesce(anulada_en, creado_en), medio_pago, total, neto, iva, a_cobrar, coalesce(motivo_anulacion, 'Anulada'), 'hecho'
  FROM ventas WHERE estado = 'anulada';

INSERT INTO envios_sii (tipo_dte, folio, venta_id, estado, track_id, creado_en, enviado_en)
SELECT 39, folio, id, CASE WHEN boleta_estado IN ('simulada', 'aceptada', 'rechazada') THEN boleta_estado ELSE 'pendiente' END,
       boleta_track_id, creado_en, creado_en
  FROM ventas;
INSERT INTO envios_sii (tipo_dte, folio, nota_credito_id, estado, creado_en, enviado_en)
SELECT 61, folio, id, 'simulada', creado_en, creado_en FROM notas_credito;

UPDATE turnos_caja t SET
  total_vendido = (SELECT coalesce(sum(a_cobrar), 0) FROM ventas v WHERE v.turno_id = t.id),
  total_devuelto = (SELECT coalesce(sum(monto_devuelto), 0) FROM notas_credito n WHERE n.turno_id = t.id),
  efectivo_devuelto = (SELECT coalesce(sum(monto_devuelto), 0) FROM notas_credito n WHERE n.turno_id = t.id AND n.medio_pago = 'efectivo')
 WHERE cerrado_en IS NOT NULL;

INSERT INTO folios (tipo_dte, siguiente, hasta) VALUES
  (39, (SELECT coalesce(max(folio), 0) + 1 FROM ventas), 2147483646),
  (61, (SELECT coalesce(max(folio), 0) + 1 FROM notas_credito), 2147483646);

UPDATE ventas SET estado = 'emitida' WHERE estado = 'anulada';
ALTER TABLE ventas DROP CONSTRAINT ventas_estado_check;
ALTER TABLE ventas ADD CONSTRAINT ventas_estado_check CHECK (estado IN ('pendiente', 'emitida', 'fallida'));
ALTER TABLE ventas ADD CONSTRAINT ventas_emitida_con_folio CHECK (estado <> 'emitida' OR folio IS NOT NULL);
ALTER TABLE ventas ALTER COLUMN estado SET DEFAULT 'pendiente';
ALTER TABLE ventas DROP COLUMN boleta_estado;
ALTER TABLE ventas DROP COLUMN boleta_track_id;
ALTER TABLE ventas DROP COLUMN anulada_en;
ALTER TABLE ventas DROP COLUMN anulada_por;
ALTER TABLE ventas DROP COLUMN motivo_anulacion;
DROP SEQUENCE folio_boleta;
