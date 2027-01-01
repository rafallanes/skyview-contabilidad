import { signIn } from "@/auth";
import { BotonEnvio } from "@/components/BotonEnvio";

const ERRORES: Record<string, string> = {
  AccessDenied:
    "Esta cuenta no tiene acceso a la contabilidad. Entra con tu cuenta de skyview.es o pide acceso a Rafa.",
  Configuration:
    "El acceso con Google no está bien configurado. Avisa a quien mantiene la app.",
};

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  return (
    <div className="mx-auto mt-24 max-w-sm">
      <p className="sv-eyebrow mb-2">SkyView</p>
      <h1 className="sv-h1 mb-3">Contabilidad del grupo.</h1>
      <p className="mb-8 text-fg-secondary">
        Acceso con tu cuenta de skyview.es.
      </p>
      {error && (
        <p role="alert" className="mb-6 border-l-2 border-onyx pl-3">
          {ERRORES[error] ?? "No se ha podido entrar. Vuelve a intentarlo."}
        </p>
      )}
      <form
        action={async () => {
          "use server";
          await signIn("google", { redirectTo: "/" });
        }}
      >
        <BotonEnvio enCurso="Abriendo Google…">Entrar con Google →</BotonEnvio>
      </form>
    </div>
  );
}
