"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

type Aviso = { id: number; texto: string; tipo: "ok" | "error" };

/** Muestra un aviso breve abajo a la derecha. Se puede llamar desde cualquier componente de cliente. */
export function avisar(texto: string, tipo: Aviso["tipo"] = "ok") {
  dispatchEvent(new CustomEvent("sv-aviso", { detail: { texto, tipo } }));
}

export function Avisos() {
  const [lista, setLista] = useState<Aviso[]>([]);
  useEffect(() => {
    let n = 0;
    const h = (e: Event) => {
      const { texto, tipo } = (e as CustomEvent<Omit<Aviso, "id">>).detail;
      const id = ++n;
      setLista((l) => [...l.slice(-2), { id, texto, tipo }]);
      // Los errores se quedan hasta que se cierran; los avisos de éxito se van solos.
      if (tipo === "ok")
        setTimeout(() => setLista((l) => l.filter((a) => a.id !== id)), 5000);
    };
    addEventListener("sv-aviso", h);
    return () => removeEventListener("sv-aviso", h);
  }, []);
  return (
    <div
      className="pointer-events-none fixed right-6 bottom-6 z-50 grid w-[min(380px,calc(100vw-48px))] gap-2"
      role="status"
      aria-live="polite"
    >
      {lista.map((a) => (
        <div
          key={a.id}
          className={`pointer-events-auto flex items-start gap-3 rounded-md border p-4 text-[14px] shadow-[0_8px_24px_rgba(17,17,17,.05)] ${
            a.tipo === "error"
              ? "border-onyx bg-white text-onyx"
              : "border-onyx bg-onyx text-white"
          }`}
        >
          <span className="flex-1">{a.texto}</span>
          <button
            aria-label="Cerrar aviso"
            className="opacity-64 hover:opacity-100"
            onClick={() => setLista((l) => l.filter((x) => x.id !== a.id))}
          >
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>
      ))}
    </div>
  );
}
