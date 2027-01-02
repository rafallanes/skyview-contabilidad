import Link from "next/link";
import { auth, signOut } from "@/auth";
import { BotonEnvio } from "./BotonEnvio";

const ENLACES = [
  ["/", "Inicio"],
  ["/facturas?dir=emitida", "Emitidas"],
  ["/facturas?dir=recibida", "Recibidas"],
  ["/revisar", "A revisar"],
  ["/buzon", "Buzón"],
  ["/importar", "Importar"],
  ["/cuadre", "Cuadre"],
  ["/drive", "Drive"],
  ["/exportar", "Exportar"],
] as const;

/** Sobre ónice el foco es blanco (el cobalto no llega al contraste mínimo). */
const FOCO =
  "rounded-sm focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white";

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;
  return (
    <nav
      aria-label="Principal"
      className="border-b border-graphite-40 bg-onyx text-white"
    >
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-6 px-4 sm:px-6">
        <span className="hidden shrink-0 text-[14px] font-semibold md:inline">
          SkyView · Contabilidad
        </span>
        {/* En móvil los enlaces se desplazan en horizontal en lugar de desbordar la página. */}
        <div className="-mx-1 flex min-w-0 flex-1 gap-5 overflow-x-auto px-1 text-[14px] font-medium whitespace-nowrap">
          {ENLACES.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              className={`text-white/80 hover:text-white ${FOCO}`}
            >
              {label}
            </Link>
          ))}
        </div>
        <form
          className="shrink-0"
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
        >
          <BotonEnvio
            enCurso="Saliendo…"
            className={`inline-flex min-h-6 items-center text-[12px] text-white/64 hover:text-white ${FOCO}`}
          >
            <span className="hidden lg:inline">{session.user.email} · </span>
            Salir
          </BotonEnvio>
        </form>
      </div>
    </nav>
  );
}
