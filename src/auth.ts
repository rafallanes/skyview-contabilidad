import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

const DOMINIO = "skyview.es";

const lista = (v: string | undefined) =>
  (v ?? "")
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Quién puede entrar. Si AUTH_USUARIOS tiene correos, solo esos (la contabilidad de las cuatro
 * sociedades, incluida la del autónomo, no es para toda la plantilla). Si está vacía, cualquier
 * cuenta de skyview.es más las de AUTH_ALLOWED_EMAILS.
 */
export function permitido(email: string | null | undefined) {
  const e = (email ?? "").toLowerCase();
  if (!e) return false;
  const usuarios = lista(process.env.AUTH_USUARIOS);
  if (usuarios.length) return usuarios.includes(e);
  return (
    e.endsWith(`@${DOMINIO}`) ||
    lista(process.env.AUTH_ALLOWED_EMAILS).includes(e)
  );
}

function soloDominio() {
  const usuarios = lista(process.env.AUTH_USUARIOS);
  return (
    usuarios.every((e) => e.endsWith(`@${DOMINIO}`)) &&
    lista(process.env.AUTH_ALLOWED_EMAILS).length === 0
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Google({
      authorization: {
        // hd limita el selector de Google a cuentas de skyview.es: solo se pone si no hay usuarios de fuera.
        params: soloDominio()
          ? { hd: DOMINIO, prompt: "select_account" }
          : { prompt: "select_account" },
      },
    }),
  ],
  pages: { signIn: "/login", error: "/login" },
  // Una semana: quien sale de la lista pierde el acceso en la siguiente petición (ver authorized).
  session: { maxAge: 7 * 24 * 60 * 60 },
  callbacks: {
    signIn({ profile }) {
      return Boolean(profile?.email_verified) && permitido(profile?.email);
    },
    // Se comprueba en cada petición, no solo al entrar: quitar a alguien de la lista le corta el acceso.
    authorized({ auth }) {
      return permitido(auth?.user?.email);
    },
  },
});

/** Para acciones de servidor y rutas de API: no se fían solo del middleware. */
export async function exigirSesion() {
  const s = await auth();
  const email = s?.user?.email;
  if (!permitido(email))
    throw new Error("Sesión caducada o sin permiso. Vuelve a entrar.");
  return email!;
}
