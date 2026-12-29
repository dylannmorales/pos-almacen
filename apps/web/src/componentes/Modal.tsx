import { useEffect, useRef, type ReactNode, type RefObject } from 'react';

export function Modal({
  titulo,
  children,
  alCerrar,
  ancho,
  enfocarVentana,
}: {
  titulo: string;
  children: ReactNode;
  alCerrar: () => void;
  ancho?: boolean;
  /** Enfoca la ventana y no un botón, para que un Enter no elija nada. */
  enfocarVentana?: RefObject<HTMLDivElement | null>;
}) {
  const propia = useRef<HTMLDivElement>(null);
  const ref = enfocarVentana ?? propia;
  useEffect(() => {
    // Prioridad: el elemento marcado, luego el primer campo, luego el botón principal.
    const md = ref.current;
    const el = enfocarVentana
      ? md
      : ['[autofocus]', 'input', 'button.pri', 'button'].map((s) => md?.querySelector<HTMLElement>(s)).find(Boolean);
    el?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        alCerrar();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alCerrar, ref, enfocarVentana]);
  return (
    <div id="ov" onMouseDown={(e) => e.target === e.currentTarget && alCerrar()}>
      <div id="md" ref={ref} tabIndex={-1} className={ancho ? 'wide' : undefined} role="dialog" aria-modal="true" aria-labelledby="mdt">
        <h2 id="mdt">{titulo}</h2>
        {children}
      </div>
    </div>
  );
}
