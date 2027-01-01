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
  ["/exportar", "Exportar"],
] as const;

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;
  return (
    <nav className="h-14 border-b border-graphite-40 bg-onyx text-white">
      <div className="mx-auto flex h-full max-w-[1280px] items-center gap-8 px-6">
        <span className="text-[14px] font-semibold">SkyView · Contabilidad</span>
        <div className="flex flex-1 gap-5 text-[14px] font-medium">
          {ENLACES.map(([href, label]) => (
            <Link key={href} href={href} className="text-white/80 hover:text-white">
              {label}
            </Link>
          ))}
        </div>
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
        >
          <BotonEnvio enCurso="Saliendo…" className="text-[12px] text-white/64 hover:text-white">{session.user.email} · Salir</BotonEnvio>
        </form>
      </div>
    </nav>
  );
}
