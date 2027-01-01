"use client";

/** Descartar exige motivo y una confirmación explícita: por norma no se descarta nada antes de que lo vea la gestoría. */
export function BotonDescartar({ action }: { action: (form: FormData) => Promise<void> }) {
  return (
    <button
      formAction={action}
      className="sv-btn ml-auto text-fg-secondary underline-offset-4 hover:text-onyx hover:underline"
      onClick={(e) => {
        const form = e.currentTarget.form;
        const motivo = (form?.elements.namedItem("comentario") as HTMLTextAreaElement | null)?.value.trim();
        if (!motivo) {
          e.preventDefault();
          alert("Para descartar una factura escribe antes el motivo en el comentario.");
          return;
        }
        if (!confirm("¿Seguro que quieres descartarla? Dejará de contar en los totales y en el Excel de la gestoría. Si tienes dudas, usa «Para la gestoría».")) {
          e.preventDefault();
        }
      }}
    >
      Descartar…
    </button>
  );
}
