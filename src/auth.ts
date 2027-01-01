import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

/** Solo cuentas del dominio skyview.es (o las que se añadan en AUTH_ALLOWED_EMAILS). */
const DOMINIO = "skyview.es";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google({ authorization: { params: { hd: DOMINIO, prompt: "select_account" } } })],
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    signIn({ profile }) {
      const email = profile?.email?.toLowerCase() ?? "";
      const extra = (process.env.AUTH_ALLOWED_EMAILS ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
      return Boolean(profile?.email_verified) && (email.endsWith(`@${DOMINIO}`) || extra.includes(email));
    },
    authorized({ auth }) {
      return Boolean(auth?.user);
    },
  },
});
