"use client";

import { useFormStatus } from "react-dom";

/** Botón de envío que se desactiva y cambia el texto mientras el formulario trabaja. */
export function BotonEnvio({
  children,
  enCurso,
  className = "sv-btn sv-btn-primary",
}: {
  children: React.ReactNode;
  enCurso: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      className={`${className} disabled:cursor-wait disabled:opacity-60`}
      disabled={pending}
      aria-busy={pending}
    >
      {pending ? enCurso : children}
    </button>
  );
}
