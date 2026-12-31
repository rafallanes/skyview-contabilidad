import { signIn } from "@/auth";

export default function Login() {
  return (
    <div className="mx-auto mt-24 max-w-sm">
      <p className="sv-eyebrow mb-2">SkyView</p>
      <h1 className="sv-h1 mb-3">Contabilidad del grupo.</h1>
      <p className="mb-8 text-fg-secondary">Acceso con tu cuenta de skyview.es.</p>
      <form
        action={async () => {
          "use server";
          await signIn("google", { redirectTo: "/" });
        }}
      >
        <button className="sv-btn sv-btn-primary">Entrar con Google →</button>
      </form>
    </div>
  );
}
