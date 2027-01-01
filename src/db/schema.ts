import {
  pgTable,
  text,
  serial,
  integer,
  bigint,
  boolean,
  date,
  timestamp,
  real,
  numeric,
  uniqueIndex,
  index,
  pgEnum,
  jsonb,
  primaryKey,
} from "drizzle-orm/pg-core";

/** Importes siempre en céntimos (enteros) para no arrastrar errores de coma flotante. */
const cents = (name: string) =>
  bigint(name, { mode: "number" }).notNull().default(0);

export const direccionEnum = pgEnum("direccion", ["emitida", "recibida"]);
export const tipoFacturaEnum = pgEnum("tipo_factura", [
  "ordinaria",
  "rectificativa",
  "proforma",
]);
export const origenEnum = pgEnum("origen", [
  "facturel",
  "holded",
  "buzon",
  "drive",
  "manual",
]);
export const estadoPagoEnum = pgEnum("estado_pago", [
  "pendiente",
  "pagada",
  "anulada",
]);
export const estadoBuzonEnum = pgEnum("estado_buzon", [
  "procesado",
  "no_factura",
  "error",
  "duplicado",
]);

export const sociedades = pgTable("sociedades", {
  id: text("id").primaryKey(), // iberia | ideas | brabbo | rafa
  nombre: text("nombre").notNull(),
  nif: text("nif").notNull().unique(),
  tipo: text("tipo", { enum: ["sl", "autonomo"] }).notNull(),
  driveRecibidas: text("drive_recibidas"),
  driveEmitidas: text("drive_emitidas"),
  activa: boolean("activa").notNull().default(true),
});

export const facturas = pgTable(
  "facturas",
  {
    id: serial("id").primaryKey(),
    sociedadId: text("sociedad_id")
      .notNull()
      .references(() => sociedades.id),
    direccion: direccionEnum("direccion").notNull(),
    tipo: tipoFacturaEnum("tipo").notNull().default("ordinaria"),
    numero: text("numero").notNull(),
    fecha: date("fecha").notNull(),
    terceroNif: text("tercero_nif"),
    terceroNombre: text("tercero_nombre").notNull(),
    terceroPais: text("tercero_pais").notNull().default("ES"),
    concepto: text("concepto"),
    base: cents("base"),
    tipoIva: numeric("tipo_iva", { precision: 5, scale: 2 }),
    cuotaIva: cents("cuota_iva"),
    exenta: cents("exenta"),
    retencion: cents("retencion"),
    total: cents("total"),
    moneda: text("moneda").notNull().default("EUR"),
    inversionSujetoPasivo: boolean("inversion_sujeto_pasivo")
      .notNull()
      .default(false),
    rectificaA: text("rectifica_a"),
    estadoPago: estadoPagoEnum("estado_pago").notNull().default("pendiente"),
    origen: origenEnum("origen").notNull(),
    driveFileId: text("drive_file_id"),
    pdfSha256: text("pdf_sha256"),
    revisar: boolean("revisar").notNull().default(false),
    /** Pendiente de que la gestoría la revise; sigue contando en los totales. */
    gestoria: boolean("gestoria").notNull().default(false),
    confianza: real("confianza"),
    /** Carpeta y nombre que tiene el PDF en Drive la última vez que se ordenó ("carpeta|nombre"). */
    driveOrden: text("drive_orden"),
    notas: text("notas"),
    creadaEn: timestamp("creada_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("facturas_unica").on(
      t.sociedadId,
      t.direccion,
      t.terceroNif,
      t.numero,
    ),
    uniqueIndex("facturas_pdf").on(t.pdfSha256),
    index("facturas_fecha").on(t.sociedadId, t.fecha),
  ],
);

export const buzon = pgTable("buzon", {
  id: serial("id").primaryKey(),
  gmailMessageId: text("gmail_message_id").notNull().unique(),
  buzon: text("buzon", { enum: ["facturas", "notificaciones"] }).notNull(),
  remitente: text("remitente"),
  asunto: text("asunto"),
  recibidoEn: timestamp("recibido_en", { withTimezone: true }),
  estado: estadoBuzonEnum("estado").notNull(),
  facturaIds: integer("factura_ids").array().notNull().default([]),
  detalle: text("detalle"),
  procesadoEn: timestamp("procesado_en", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const anomalias = pgTable(
  "anomalias",
  {
    id: serial("id").primaryKey(),
    clave: text("clave").notNull(), // identifica la anomalía para no duplicarla
    sociedadId: text("sociedad_id").references(() => sociedades.id),
    facturaId: integer("factura_id").references(() => facturas.id, {
      onDelete: "cascade",
    }),
    tipo: text("tipo", {
      enum: ["duplicado", "numeracion", "nif", "sin_pdf", "cuadre"],
    }).notNull(),
    detalle: text("detalle").notNull(),
    estado: text("estado", { enum: ["pendiente", "resuelta", "ignorada"] })
      .notNull()
      .default("pendiente"),
    creadaEn: timestamp("creada_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("anomalias_clave").on(t.clave)],
);

/** Cada PDF de Drive revisado, sea o no factura, para no volver a leerlo. */
export const archivosDrive = pgTable("archivos_drive", {
  driveFileId: text("drive_file_id").primaryKey(),
  sociedadId: text("sociedad_id")
    .notNull()
    .references(() => sociedades.id),
  nombre: text("nombre").notNull(),
  estado: estadoBuzonEnum("estado").notNull(),
  facturaId: integer("factura_id").references(() => facturas.id, {
    onDelete: "set null",
  }),
  detalle: text("detalle"),
  procesadoEn: timestamp("procesado_en", { withTimezone: true })
    .notNull()
    .defaultNow(),
  /** Ya se ha apartado de la carpeta de entrada (duplicados y PDF que no son factura). */
  apartado: boolean("apartado").notNull().default(false),
});

export type Sociedad = typeof sociedades.$inferSelect;
export type Factura = typeof facturas.$inferSelect;
export type NuevaFactura = typeof facturas.$inferInsert;

/** Historial de cada factura: comentarios y decisiones de revisión, con autor y fecha. */
export const comentarios = pgTable(
  "comentarios",
  {
    id: serial("id").primaryKey(),
    facturaId: integer("factura_id")
      .notNull()
      .references(() => facturas.id, { onDelete: "cascade" }),
    autor: text("autor").notNull(),
    accion: text("accion", {
      enum: [
        "comentario",
        "confirmada",
        "gestoria",
        "resuelta_gestoria",
        "descartada",
      ],
    }).notNull(),
    texto: text("texto"),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("comentarios_factura").on(t.facturaId)],
);
export type Comentario = typeof comentarios.$inferSelect;

/**
 * Control de lectura de cada PDF o correo: evita que dos procesos lean el mismo a la vez
 * y limita los reintentos de los que fallan siempre. La clave es "drive:<id>" o "correo:<id>".
 */
export const ingestaIntentos = pgTable("ingesta_intentos", {
  clave: text("clave").primaryKey(),
  intentos: integer("intentos").notNull().default(0),
  error: text("error"),
  enCursoHasta: timestamp("en_curso_hasta", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Carpetas de Drive que crea y gestiona la app (año, trimestre, emitidas, recibidas…). */
export const carpetasDrive = pgTable("carpetas_drive", {
  clave: text("clave").primaryKey(),
  driveId: text("drive_id").notNull(),
});

/** Hoja índice de cada trimestre en Drive y la huella de los datos con que se generó. */
export const indicesDrive = pgTable("indices_drive", {
  clave: text("clave").primaryKey(),
  driveId: text("drive_id").notNull(),
  huella: text("huella").notNull(),
  actualizadoEn: timestamp("actualizado_en", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type Incidencia = {
  tipo: "sin_pdf" | "pdf_borrado" | "pdf_papelera" | "huerfano" | "error";
  sociedadId?: string;
  facturaId?: number;
  fileId?: string;
  detalle: string;
};

/** Cada pasada de las automatizaciones (lectura del buzón y Drive, orden de Drive), con su resultado. */
export const ejecuciones = pgTable(
  "ejecuciones",
  {
    id: serial("id").primaryKey(),
    tipo: text("tipo", { enum: ["ingesta", "orden"] }).notNull(),
    origen: text("origen", { enum: ["cron", "manual"] }).notNull(),
    inicio: timestamp("inicio", { withTimezone: true }).notNull(),
    fin: timestamp("fin", { withTimezone: true }).notNull().defaultNow(),
    ok: boolean("ok").notNull(),
    resumen: jsonb("resumen")
      .$type<Record<string, number | string>>()
      .notNull()
      .default({}),
    incidencias: jsonb("incidencias")
      .$type<Incidencia[]>()
      .notNull()
      .default([]),
  },
  (t) => [index("ejecuciones_tipo").on(t.tipo, t.fin)],
);

/** Cifras de los modelos que presenta la gestoría, para compararlas con las de la app. Céntimos. */
export const declaraciones = pgTable(
  "declaraciones",
  {
    sociedadId: text("sociedad_id")
      .notNull()
      .references(() => sociedades.id),
    anio: integer("anio").notNull(),
    t: integer("t").notNull(),
    cuotaDevengada: bigint("cuota_devengada", { mode: "number" }),
    cuotaDeducible: bigint("cuota_deducible", { mode: "number" }),
    resultadoIva: bigint("resultado_iva", { mode: "number" }),
    retenciones: bigint("retenciones", { mode: "number" }),
    autor: text("autor").notNull(),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sociedadId, t.anio, t.t] })],
);
export type Ejecucion = typeof ejecuciones.$inferSelect;
