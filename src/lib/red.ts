/** Para el navegador: qué decir cuando una acción del servidor no llega a responder. */
export const SIN_CONEXION =
  "No hay conexión con el servidor y no se ha guardado nada. Comprueba la red y vuelve a intentarlo.";
export const SESION_CADUCADA =
  "Tu sesión ha caducado y no se ha guardado nada. Recarga la página para volver a entrar.";
const SIN_RESPUESTA =
  "El servidor no ha respondido y puede que no se haya guardado. Recarga la página para comprobarlo.";

/** Redirecciones y «no encontrado» de Next viajan como errores: esos no se tapan. */
function esDeNext(e: unknown): boolean {
  const d = (e as { digest?: unknown } | null)?.digest;
  return typeof d === "string" && d.startsWith("NEXT_");
}

/**
 * Por qué no ha respondido: sin red, sesión caducada (el middleware devuelve el login en vez
 * de la acción) o un fallo del servidor. Se pregunta a la ruta de sesión, que no pide login.
 */
async function motivo(sinConexion: string): Promise<string> {
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return sinConexion;
  try {
    const r = await fetch("/api/auth/session", { cache: "no-store" });
    const s = (await r.json()) as { user?: unknown } | null;
    return s?.user ? SIN_RESPUESTA : SESION_CADUCADA;
  } catch {
    return sinConexion;
  }
}

/**
 * Envuelve una acción del servidor para que un corte de red, una sesión caducada o un
 * despliegue a mitad se queden en un aviso en la propia pantalla en vez de tirar la página.
 */
export function conRed<A extends unknown[], R>(
  accion: (...a: A) => Promise<R>,
  fallo: (mensaje: string) => R,
  mensaje = SIN_CONEXION,
): (...a: A) => Promise<R> {
  return async (...a: A) => {
    try {
      return await accion(...a);
    } catch (e) {
      if (esDeNext(e)) throw e;
      console.error(e);
      return fallo(await motivo(mensaje));
    }
  };
}
