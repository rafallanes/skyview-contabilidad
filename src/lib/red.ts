/** Para el navegador: qué decir cuando una acción del servidor no llega a responder. */
export const SIN_CONEXION =
  "No hay conexión con el servidor y no se ha guardado nada. Comprueba la red y vuelve a intentarlo.";

/** Redirecciones y «no encontrado» de Next viajan como errores: esos no se tapan. */
function esDeNext(e: unknown): boolean {
  const d = (e as { digest?: unknown } | null)?.digest;
  return typeof d === "string" && d.startsWith("NEXT_");
}

/**
 * Envuelve una acción del servidor para que un corte de red (o un despliegue a mitad)
 * se quede en un aviso en la propia pantalla en vez de tirar la página entera.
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
      return fallo(mensaje);
    }
  };
}
