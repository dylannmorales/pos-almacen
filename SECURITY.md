# Seguridad

## Qué protege el sistema

- **Contraseñas:** se guardan con Argon2id (parámetros recomendados por OWASP), nunca en texto plano. Mínimo 10 caracteres.
- **Intentos fallidos:** tras 5 intentos seguidos la cuenta se bloquea 15 minutos y queda en la bitácora. La respuesta es la misma si el usuario no existe, para no revelar qué usuarios hay.
- **Sesiones:** token aleatorio de 256 bits en una cookie `httpOnly` y `SameSite=Strict` (`Secure` en producción). En la base solo se guarda su hash SHA-256. Desactivar a un usuario, cambiar su rol o restablecer su contraseña cierra sus sesiones.
- **CSRF:** la API solo acepta cuerpos JSON y la cookie es `SameSite=Strict`.
- **Permisos:** cada ruta declara si pide sesión o rol de administrador; un cajero no puede crear productos, ajustar stock, ver la bitácora ni administrar usuarios.
- **Bitácora:** toda acción relevante (inicios de sesión, cambios de precio con valor anterior y nuevo, ajustes de stock con motivo, cambios de usuarios) se registra con usuario, caja y hora. Un trigger de PostgreSQL impide modificarla o borrarla.
- **Datos de tarjetas:** el sistema nunca recibe números de tarjeta ni PIN. Los lee el terminal de pago integrado (Transbank o Getnet), que solo devuelve el resultado.
- **Secretos:** certificados digitales, folios (CAF) y claves de API van en variables de entorno o archivos fuera del repositorio. El `.gitignore` bloquea `.env`, `*.pfx`, `*.p12`, `*.pem` y `*.key`.

## Reportar una vulnerabilidad

Si encuentras un problema de seguridad, no abras un issue público. Usa la opción **Report a vulnerability** en la pestaña *Security* de este repositorio.
