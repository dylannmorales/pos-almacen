export const pesos = (n: number) => (n < 0 ? '-' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('es-CL');
export const hora = (t: string | number) => new Date(t).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
export const fechaHora = (t: string | number) =>
  new Date(t).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const cantidad = (n: number) => n.toLocaleString('es-CL', { maximumFractionDigits: 3 });
export const MEDIOS: Record<string, string> = { efectivo: 'Efectivo', debito: 'Débito', credito: 'Crédito', transferencia: 'Transferencia' };
