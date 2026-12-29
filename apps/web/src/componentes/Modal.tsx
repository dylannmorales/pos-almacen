import { useEffect, useRef, type ReactNode } from 'react';

export function Modal({
  titulo,
  children,
  alCerrar,
  ancho,
}: {
  titulo: string;
  children: ReactNode;
  alCerrar: () => void;
  ancho?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Prioridad: el elemento marcado, luego el primer campo, luego el botón principal.
    const md = ref.current;
    const el = ['[autofocus]', 'input', 'button.pri', 'button'].map((s) => md?.querySelector<HTMLElement>(s)).find(Boolean);
    el?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        alCerrar();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alCerrar]);
  return (
    <div id="ov" onMouseDown={(e) => e.target === e.currentTarget && alCerrar()}>
      <div id="md" ref={ref} className={ancho ? 'wide' : undefined} role="dialog" aria-modal="true" aria-labelledby="mdt">
        <h2 id="mdt">{titulo}</h2>
        {children}
      </div>
    </div>
  );
}
