import { google } from "googleapis";

/**
 * Acceso a Gmail y Drive con la cuenta de Rafa mediante un refresh token
 * (se obtiene una vez desde OAuth Playground; ver README).
 */
function auth() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } =
    process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) {
    throw new Error(
      "Faltan GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET o GOOGLE_REFRESH_TOKEN",
    );
  }
  const o = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  o.setCredentials({ refresh_token: GOOGLE_REFRESH_TOKEN });
  return o;
}

// Sin tiempo máximo, una llamada colgada a Google bloquearía la función hasta que la maten.
google.options({ timeout: 60_000, retry: true });

export const drive = () => google.drive({ version: "v3", auth: auth() });
export const gmail = () => google.gmail({ version: "v1", auth: auth() });

export const SCOPES_GOOGLE = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/drive",
];

export const urlDrive = (fileId: string) =>
  `https://drive.google.com/file/d/${fileId}/view`;
