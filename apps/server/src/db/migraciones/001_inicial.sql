-- Esquema inicial: usuarios, sesiones, productos, movimientos de stock y bitácora.
-- Los montos son enteros en pesos chilenos (IVA incluido).

CREATE TYPE rol_usuario AS ENUM ('cajero', 'admin');

CREATE TABLE usuarios (
  id               serial PRIMARY KEY,
  usuario          text NOT NULL UNIQUE CHECK (usuario ~ '^[a-z0-9._-]{3,32}$'),
  nombre           text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 80),
  password_hash    text NOT NULL,
  rol              rol_usuario NOT NULL,
  activo           boolean NOT NULL DEFAULT true,
  intentos_fallidos integer NOT NULL DEFAULT 0,
  bloqueado_hasta  timestamptz,
  creado_en        timestamptz NOT NULL DEFAULT now()
);

-- Solo se guarda el hash SHA-256 del token: si alguien copia la base no puede usar las sesiones.
CREATE TABLE sesiones (
  token_hash  text PRIMARY KEY,
  usuario_id  integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  caja        text NOT NULL,
  creada_en   timestamptz NOT NULL DEFAULT now(),
  expira_en   timestamptz NOT NULL
);
CREATE INDEX sesiones_usuario ON sesiones (usuario_id);

CREATE TABLE productos (
  id             serial PRIMARY KEY,
  codigo         text NOT NULL UNIQUE,
  nombre         text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 120),
  categoria      text NOT NULL DEFAULT 'General',
  precio         integer NOT NULL CHECK (precio >= 0),
  -- Unidades, o kilos con hasta 3 decimales en productos pesables.
  stock          numeric(12,3) NOT NULL DEFAULT 0,
  stock_minimo   numeric(12,3) NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
  pesable        boolean NOT NULL DEFAULT false,
  es_alcohol     boolean NOT NULL DEFAULT false,
  activo         boolean NOT NULL DEFAULT true,
  creado_en      timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX productos_nombre ON productos (lower(nombre));

-- Todo cambio de stock queda registrado con quién, cuándo y por qué.
CREATE TABLE movimientos_stock (
  id               bigserial PRIMARY KEY,
  producto_id      integer NOT NULL REFERENCES productos(id),
  tipo             text NOT NULL CHECK (tipo IN ('ingreso', 'ajuste', 'venta', 'anulacion')),
  cantidad         numeric(12,3) NOT NULL CHECK (cantidad <> 0),
  stock_resultante numeric(12,3) NOT NULL,
  motivo           text,
  usuario_id       integer NOT NULL REFERENCES usuarios(id),
  creado_en        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX movimientos_producto ON movimientos_stock (producto_id, creado_en DESC);

-- Bitácora de auditoría: solo se puede insertar. Un trigger bloquea cambios y borrados.
CREATE TABLE bitacora (
  id          bigserial PRIMARY KEY,
  creado_en   timestamptz NOT NULL DEFAULT now(),
  usuario_id  integer REFERENCES usuarios(id),
  caja        text NOT NULL,
  accion      text NOT NULL,
  entidad     text,
  entidad_id  text,
  detalle     jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX bitacora_fecha ON bitacora (creado_en DESC);

CREATE FUNCTION bitacora_inmutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La bitácora no se puede modificar ni borrar';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER bitacora_sin_cambios
  BEFORE UPDATE OR DELETE ON bitacora
  FOR EACH ROW EXECUTE FUNCTION bitacora_inmutable();

CREATE TRIGGER bitacora_sin_truncate
  BEFORE TRUNCATE ON bitacora
  FOR EACH STATEMENT EXECUTE FUNCTION bitacora_inmutable();
