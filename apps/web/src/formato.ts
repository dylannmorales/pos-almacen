export const pesos = (n: number) => (n < 0 ? '-' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('es-CL');
export const hora = (t: string | number) =>
  new Date(t).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const fechaHora = (t: string | number) =>
  new Date(t).toLocaleString('es-CL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
export const cantidad = (n: number) => n.toLocaleString('es-CL', { maximumFractionDigits: 3 });
export const MEDIOS: Record<string, string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  transferencia: 'Transferencia',
};

export const iniciales = (nombre: string) =>
  nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

// Un color por categoría, para reconocer los productos de un vistazo.
const COLORES = ['#c8371e', '#3b6ea5', '#2f8a5b', '#b7791f', '#7a4fa0', '#1f8a8a', '#a8436b', '#5b6b2f'];
export function colorCategoria(categoria: string): string {
  let h = 0;
  for (const c of categoria) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORES[h % COLORES.length]!;
}

/** Fecha AAAA-MM-DD en Chile, desplazada n días. */
export function diaChile(desplazamiento = 0): string {
  return new Date(Date.now() + desplazamiento * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
}
