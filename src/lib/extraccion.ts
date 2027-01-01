import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { SOCIEDADES } from "./sociedades";

/** Lo que Claude devuelve al leer un PDF. Importes en euros con decimales. */
export const FacturaExtraida = z.object({
  es_factura: z
    .boolean()
    .describe(
      "false si el documento no es una factura (presupuesto, albarán, publicidad, notificación…)",
    ),
  tipo: z.enum(["ordinaria", "rectificativa", "proforma"]),
  numero: z.string(),
  fecha: z.string().describe("AAAA-MM-DD"),
  emisor_nombre: z.string(),
  emisor_nif: z
    .string()
    .describe(
      "NIF/CIF/VAT del emisor tal como aparece; cadena vacía si no hay",
    ),
  emisor_pais: z
    .string()
    .describe("Código ISO de 2 letras del país del emisor"),
  receptor_nombre: z.string(),
  receptor_nif: z.string(),
  concepto: z.string().describe("Resumen del concepto en una línea"),
  moneda: z.string().describe("Código ISO, p. ej. EUR o USD"),
  base_imponible: z.number(),
  tipo_iva: z.number().describe("Porcentaje principal de IVA, 0 si no lleva"),
  cuota_iva: z.number(),
  importe_exento: z.number().describe("Parte exenta o no sujeta, 0 si no hay"),
  retencion_irpf: z
    .number()
    .describe("Importe retenido en positivo, 0 si no hay"),
  total: z.number(),
  rectifica_a: z
    .string()
    .describe("Número de la factura rectificada, cadena vacía si no aplica"),
  confianza: z.number().describe("0 a 1: seguridad global de la extracción"),
  dudas: z.string().describe("Qué no está claro; cadena vacía si nada"),
});
export type FacturaExtraida = z.infer<typeof FacturaExtraida>;

const SISTEMA = `Extraes datos de facturas españolas e internacionales para la contabilidad de un grupo de empresas.
Sociedades del grupo (pueden ser emisoras o receptoras): ${SOCIEDADES.map((s) => `${s.nombre} (${s.nif})`).join("; ")}.
Reglas:
- Copia número, fechas y NIF exactamente como aparecen. Convierte la fecha a AAAA-MM-DD.
- Importes en la moneda de la factura, con punto decimal. La retención va en positivo.
- Una rectificativa con importes negativos se devuelve con importes negativos.
- Si un dato no aparece, usa cadena vacía o 0 y explícalo en "dudas"; no lo inventes.
- Pedidos, presupuestos, albaranes, recibos de pago sin datos fiscales o notificaciones: es_factura = false.
- Una factura proforma es tipo "proforma" (no tiene valor fiscal).
- Si el PDF contiene varias facturas, extrae la primera e indica en "dudas" cuántas hay y sus números.
- Baja la confianza si el documento está escaneado con mala calidad, faltan datos o los importes no cuadran.`;

let _client: Anthropic | undefined;
// Sin tiempo máximo, una lectura colgada agotaría los 300 s de la función y perdería la tanda entera.
const client = () =>
  (_client ??= new Anthropic({ timeout: 120_000, maxRetries: 2 }));

/** Límite de la API para PDF. */
const MAX_PDF = 32 * 1024 * 1024;

export const MODELO_EXTRACCION = "claude-opus-5-6";

export async function extraerFactura(
  pdf: Buffer,
  nombreArchivo: string,
): Promise<FacturaExtraida> {
  if (pdf.length > MAX_PDF)
    throw new Error(
      `El PDF pesa ${Math.round(pdf.length / 1048576)} MB; el máximo es 32 MB.`,
    );
  if (!pdf.subarray(0, 1024).toString("latin1").includes("%PDF-"))
    throw new Error("El archivo no es un PDF válido.");
  const response = await client().messages.parse({
    model: MODELO_EXTRACCION,
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(FacturaExtraida) },
    system: SISTEMA,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "document",
            source: {
              type: "base64",
              media_type: "application/pdf",
              data: pdf.toString("base64"),
            },
          },
          {
            type: "text",
            text: `Archivo: ${nombreArchivo}. Extrae los datos de esta factura.`,
          },
        ],
      },
    ],
  });
  if (response.stop_reason !== "end_turn" || !response.parsed_output) {
    throw new Error(
      response.stop_reason === "refusal"
        ? "El lector se ha negado a procesar este documento."
        : response.stop_reason === "max_tokens"
          ? "El documento es demasiado largo para leerlo de una vez."
          : `La lectura no ha devuelto datos (${response.stop_reason}).`,
    );
  }
  return response.parsed_output;
}
