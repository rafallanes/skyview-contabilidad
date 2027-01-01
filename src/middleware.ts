export { auth as middleware } from "@/auth";

export const config = {
  // La ingesta programada se autentica con CRON_SECRET, no con sesión.
  matcher: [
    "/((?!api/auth|api/cron|login|_next/static|_next/image|favicon.ico).*)",
  ],
};
