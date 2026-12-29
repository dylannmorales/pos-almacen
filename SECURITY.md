# Seguridad

## Qué protege el sistema

- **Contraseñas:** se guardan con Argon2id (parámetros recomendados por OWASP), nunca en texto plano. Mínimo 10 caracteres.
- **Intentos fallidos:** tras 5 intentos seguidos la cuenta se bloquea 15 minutos y queda en la bitácora. El contador se actualiza en una sola sentencia, así intentos simultáneos no se lo saltan.
- **Sin revelar usuarios:** usuario inexistente, clave mala, cuenta desactivada y cuenta bloqueada reciben la misma respuesta, y en todos los casos se verifica una clave para que tarden lo mismo.
- **Límite por equipo:** máximo 10 intentos de inicio de sesión por minuto desde una misma IP (`LOGIN_INTENTOS_POR_MINUTO`).
- **Sesiones:** token aleatorio de 256 bits en una cookie `httpOnly` y `SameSite=Strict` (`Secure` en producción). En la base solo se guarda su hash SHA-256. Desactivar a un usuario, cambiar su rol o restablecer su contraseña cierra sus sesiones.
- **CSRF:** la API solo acepta cuerpos JSON y la cookie es `SameSite=Strict`.
- **Permisos:** cada ruta declara si pide sesión o rol de administrador; un cajero no puede crear productos, ajustar stock, ver la bitácora ni administrar usuarios.
- **Bitácora:** toda acción relevante (inicios de sesión, cambios de precio con valor anterior y nuevo, ajustes de stock con motivo, cambios de usuarios) se registra con usuario, caja y hora. Un trigger de PostgreSQL impide modificarla o borrarla.
- **Datos de tarjetas:** el sistema nunca recibe números de tarjeta ni PIN. El cobro con tarjeta hoy es simulado; con un terminal real (Transbank o Getnet), los leería el terminal, que solo devuelve el resultado.
- **Cobros consistentes:** el cobro con tarjeta ocurre fuera de las transacciones de la base. Si la venta no se puede completar después de cobrar, el cargo se reversa y queda en la bitácora; si la reversa falla, la bitácora lo marca para hacerlo a mano en el terminal.
- **Secretos:** certificados digitales, folios (CAF) y claves de API van en variables de entorno o archivos fuera del repositorio. El `.gitignore` bloquea `.env`, `*.pfx`, `*.p12`, `*.pem` y `*.key`.

## Reportar una vulnerabilidad

Si encuentras un problema de seguridad, no abras un issue público. Usa la opción **Report a vulnerability** en la pestaña *Security* de este repositorio.
