import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

interface Aviso {
  id: number;
  texto: string;
  malo: boolean;
}
const Contexto = createContext<(texto: string, malo?: boolean) => void>(() => undefined);

export function ProveedorAvisos({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const avisar = useCallback((texto: string, malo = false) => {
    const id = Date.now() + Math.random();
    setAvisos((a) => [...a.slice(-2), { id, texto, malo }]);
    setTimeout(() => setAvisos((a) => a.filter((x) => x.id !== id)), malo ? 5000 : 3000);
  }, []);
  return (
    <Contexto.Provider value={avisar}>
      {children}
      <div id="toasts" aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={`toast${a.malo ? ' bad' : ''}`}>
            {a.texto}
          </div>
        ))}
      </div>
    </Contexto.Provider>
  );
}

export const useAvisos = () => useContext(Contexto);
