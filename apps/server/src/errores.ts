/** Error con código HTTP y un mensaje que se puede mostrar al cajero. */
export class ErrorApi extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly codigo?: string,
  ) {
    super(message);
  }
}

export const noEncontrado = (que: string) => new ErrorApi(404, `${que} no existe`, 'no_encontrado');
export const prohibido = () => new ErrorApi(403, 'No tienes permiso para esta acción', 'prohibido');
export const noAutenticado = () => new ErrorApi(401, 'Debes iniciar sesión', 'no_autenticado');
