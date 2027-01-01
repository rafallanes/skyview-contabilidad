/** Traduce los errores técnicos más comunes a un mensaje que se entienda. */
export function explicarError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (m.includes("invalid_client"))
    return "Google rechaza GOOGLE_CLIENT_ID o GOOGLE_CLIENT_SECRET. Revisa que sean los del mismo cliente OAuth con el que se generó el refresh token.";
  if (m.includes("invalid_grant"))
    return "El permiso de la app para leer Gmail y Drive ha caducado o se revocó. Hay que generar un GOOGLE_REFRESH_TOKEN nuevo.";
  if (m.startsWith("Faltan")) return m;
  return `Error al procesar: ${m.slice(0, 200)}`;
}
