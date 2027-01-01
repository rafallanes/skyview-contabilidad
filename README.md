# SkyView Contabilidad

Herramienta interna para llevar la facturación del grupo (SkyView Iberia, SkyView Ideas, Brabbo Ideas y Rafael Llanes como autónomo) y preparar el paquete trimestral para la gestoría.

## Qué hace

- **Buzón facturas@skyview.es.** Una vez al día, o al pulsar «Procesar ahora», lee los correos con la etiqueta `buzon/facturas`, extrae los datos de cada PDF con Claude, guarda el PDF en la carpeta de recibidas de la sociedad del destinatario y marca el correo con `buzon/procesado`. La sociedad se decide por el NIF del receptor que figura en la factura, no por quien la envía.
- **Carpetas de Drive.** Lee los PDF que se dejen en la carpeta de recibidas de cada sociedad (y sus subcarpetas) y los registra.
- **Drive ordenado.** Cada PDF se renombra «fecha tercero número» y se mueve a su sitio: desde 2027, `Contabilidad SkyView / Año / Sociedad / nT / Emitidas · Recibidas`; lo de 2026 y antes, a subcarpetas por trimestre dentro de las carpetas del cierre de 2026. Las facturas descartadas van a «Descartadas» y lo que no es factura o está repetido, a «No contables». Cada trimestre tiene una hoja índice en Drive que se rehace cuando cambian sus facturas. Las facturas a mano se dejan en `Contabilidad SkyView / Entrada / Sociedad`.
- **Verificación diaria.** Un segundo cron (`/api/cron/orden`) comprueba que la app y Drive coinciden, corrige lo que se ha movido o renombrado y avisa de lo que no puede arreglar (PDF borrados, PDF sueltos sin factura, facturas sin PDF). Cada pasada automática queda registrada; si alguna deja de funcionar, Inicio lo avisa. Pantalla «Drive».
- **Cuadre con la gestoría.** En «Cuadre» se copian las cifras de los modelos que presenta la gestoría (303 y 111/115) y la app las compara con las suyas.
- **Reintentos.** Cada PDF o correo se reserva mientras se lee (el cron y el botón nunca leen el mismo a la vez). Si falla tres veces deja de reintentarse y aparece en el Buzón con su motivo y un botón «Reintentar».
- **Emitidas.** Se importan desde el CSV de ventas (pantalla Importar). Detecta huecos, repetidos y fechas desordenadas en la numeración.
- **Cola de revisión.** Lo que se lee con poca seguridad, no cuadra, está en otra moneda o tiene un tipo de IVA mixto se queda pendiente hasta que alguien lo confirma.
- **Exportar.** Excel por sociedad y trimestre con resumen de IVA y retenciones, hojas de emitidas y recibidas con enlace a cada PDF, y ZIP con los PDF (se monta en el navegador: las funciones de Vercel no pueden devolver más de 4,5 MB).

Las cifras fiscales son orientativas; los modelos definitivos los valida la gestoría. La app no emite facturas ni envía nada a la AEAT (Verifactu queda para una segunda fase).

## Puesta en marcha

1. **Proyecto en Vercel.** Importa este repositorio en https://vercel.com/new. El build (`vercel-build`) aplica las migraciones y carga las sociedades antes de compilar.
2. **Base de datos.** En el proyecto: Storage → Create Database → Neon → conectar. Vercel crea `DATABASE_URL`.
3. **Cliente de Google** en https://console.cloud.google.com/apis/credentials:
   - Activa Gmail API y Google Drive API.
   - Pantalla de consentimiento de tipo *Internal*.
   - Credencial *OAuth client ID* de tipo *Web application* con estas URI de redirección: `https://<dominio-de-la-app>/api/auth/callback/google` y `https://developers.google.com/oauthplayground`.
   - Usa el mismo ID y secreto en `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET` y en `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`.
4. **Refresh token.** En https://developers.google.com/oauthplayground, rueda de ajustes → *Use your own OAuth credentials* con el cliente anterior. Autoriza los scopes `https://www.googleapis.com/auth/gmail.modify` y `https://www.googleapis.com/auth/drive` con la cuenta que recibe facturas@ y es dueña de las carpetas, canjea el código y copia el *refresh token* en `GOOGLE_REFRESH_TOKEN`.
5. **Claude.** Crea una clave en https://platform.claude.com/settings/keys y ponla en `ANTHROPIC_API_KEY`.
6. **Acceso.** `AUTH_USUARIOS`: los correos que pueden entrar, separados por comas. Si se deja vacía entra cualquier cuenta de skyview.es. Quitar a alguien de la lista le corta el acceso en su siguiente petición.
7. **Secretos propios.** `AUTH_SECRET` y `CRON_SECRET`: dos cadenas aleatorias largas (`openssl rand -base64 32`).
8. **Ingesta.** `vercel.json` la programa una vez al día (06:00 UTC), el máximo del plan Hobby; el botón «Procesar ahora» del Buzón la lanza al momento. Con Vercel Pro se puede pasar a cada 15 minutos (`*/15 * * * *`).

Todas las variables están en `.env.example`. Ninguna va al repositorio.

## Desarrollo

```bash
npm install
cp .env.example .env.local   # y rellénalo
npm run db:setup             # migraciones + sociedades
npm run dev
npm test                     # pruebas (usa PGlite, no necesita base de datos)
```

Antes de cada push: `npx tsc --noEmit`, `npm test`, `npm run lint` y `npm run build`.

Importar un CSV de emitidas desde la terminal: `npx tsx scripts/importar-csv.mts iberia ventas_2026.csv`.

## Estructura

- `src/db/schema.ts`: tablas (sociedades, facturas, buzón, archivos de Drive, anomalías). Importes en céntimos.
- `src/lib/extraccion.ts`: lectura de PDF con Claude y salida estructurada.
- `src/lib/reglas.ts`: NIF, sociedad del destinatario, operaciones intragrupo, inversión del sujeto pasivo, cuadre y numeración.
- `src/lib/ingest/`: buzón de Gmail, carpetas de Drive y reservas/reintentos (`intentos.ts`).
- `src/lib/exportar.ts`: Excel y ZIP para la gestoría.
- `src/lib/sociedades.ts`: NIF y carpetas de Drive de cada sociedad.
