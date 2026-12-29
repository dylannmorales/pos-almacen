// Íconos de trazo propios, 24×24, heredan el color del texto.
const trazos = {
  venta: 'M4 5h16v10H4zM8 19h8M12 15v4M7 9h2M11 9h2M15 9h2',
  productos: 'M4 8l8-4 8 4-8 4zM4 8v8l8 4 8-4V8M12 12v8',
  caja: 'M3 7h18v12H3zM3 11h18M7 15h3M16 3l2 4M8 3L6 7',
  reportes: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  usuarios: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 3a4 4 0 010 8M22 21c0-3-1.5-5-4-5.7',
  salir: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  codigo: 'M3 5v14M6 5v14M9 5v14M13 5v14M16 5v14M18 5v14M21 5v14',
  buscar: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5',
  alerta: 'M12 3l10 18H2zM12 10v5M12 18v.5',
  info: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 11v6M12 7v.5',
  arriba: 'M12 19V5M5 12l7-7 7 7',
  abajo: 'M12 5v14M5 12l7 7 7-7',
  check: 'M4 12l5 5L20 6',
  candado: 'M5 11h14v10H5zM8 11V7a4 4 0 018 0v4',
  recibo: 'M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4',
} as const;

export type NombreIcono = keyof typeof trazos;

export function Icono({ nombre, tam = 20 }: { nombre: NombreIcono; tam?: number }) {
  return (
    <svg
      className="ico"
      width={tam}
      height={tam}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={trazos[nombre]} />
    </svg>
  );
}
