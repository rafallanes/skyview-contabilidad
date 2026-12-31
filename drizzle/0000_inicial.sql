CREATE TYPE "public"."direccion" AS ENUM('emitida', 'recibida');--> statement-breakpoint
CREATE TYPE "public"."estado_buzon" AS ENUM('procesado', 'no_factura', 'error', 'duplicado');--> statement-breakpoint
CREATE TYPE "public"."estado_pago" AS ENUM('pendiente', 'pagada', 'anulada');--> statement-breakpoint
CREATE TYPE "public"."origen" AS ENUM('facturel', 'holded', 'buzon', 'drive', 'manual');--> statement-breakpoint
CREATE TYPE "public"."tipo_factura" AS ENUM('ordinaria', 'rectificativa', 'proforma');--> statement-breakpoint
CREATE TABLE "anomalias" (
	"id" serial PRIMARY KEY NOT NULL,
	"clave" text NOT NULL,
	"sociedad_id" text,
	"factura_id" integer,
	"tipo" text NOT NULL,
	"detalle" text NOT NULL,
	"estado" text DEFAULT 'pendiente' NOT NULL,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "archivos_drive" (
	"drive_file_id" text PRIMARY KEY NOT NULL,
	"sociedad_id" text NOT NULL,
	"nombre" text NOT NULL,
	"estado" "estado_buzon" NOT NULL,
	"factura_id" integer,
	"detalle" text,
	"procesado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "buzon" (
	"id" serial PRIMARY KEY NOT NULL,
	"gmail_message_id" text NOT NULL,
	"buzon" text NOT NULL,
	"remitente" text,
	"asunto" text,
	"recibido_en" timestamp with time zone,
	"estado" "estado_buzon" NOT NULL,
	"factura_ids" integer[] DEFAULT '{}' NOT NULL,
	"detalle" text,
	"procesado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "buzon_gmail_message_id_unique" UNIQUE("gmail_message_id")
);
--> statement-breakpoint
CREATE TABLE "facturas" (
	"id" serial PRIMARY KEY NOT NULL,
	"sociedad_id" text NOT NULL,
	"direccion" "direccion" NOT NULL,
	"tipo" "tipo_factura" DEFAULT 'ordinaria' NOT NULL,
	"numero" text NOT NULL,
	"fecha" date NOT NULL,
	"tercero_nif" text,
	"tercero_nombre" text NOT NULL,
	"tercero_pais" text DEFAULT 'ES' NOT NULL,
	"concepto" text,
	"base" bigint DEFAULT 0 NOT NULL,
	"tipo_iva" numeric(5, 2),
	"cuota_iva" bigint DEFAULT 0 NOT NULL,
	"exenta" bigint DEFAULT 0 NOT NULL,
	"retencion" bigint DEFAULT 0 NOT NULL,
	"total" bigint DEFAULT 0 NOT NULL,
	"moneda" text DEFAULT 'EUR' NOT NULL,
	"inversion_sujeto_pasivo" boolean DEFAULT false NOT NULL,
	"rectifica_a" text,
	"estado_pago" "estado_pago" DEFAULT 'pendiente' NOT NULL,
	"origen" "origen" NOT NULL,
	"drive_file_id" text,
	"pdf_sha256" text,
	"revisar" boolean DEFAULT false NOT NULL,
	"confianza" real,
	"notas" text,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sociedades" (
	"id" text PRIMARY KEY NOT NULL,
	"nombre" text NOT NULL,
	"nif" text NOT NULL,
	"tipo" text NOT NULL,
	"drive_recibidas" text,
	"drive_emitidas" text,
	"activa" boolean DEFAULT true NOT NULL,
	CONSTRAINT "sociedades_nif_unique" UNIQUE("nif")
);
--> statement-breakpoint
ALTER TABLE "anomalias" ADD CONSTRAINT "anomalias_sociedad_id_sociedades_id_fk" FOREIGN KEY ("sociedad_id") REFERENCES "public"."sociedades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anomalias" ADD CONSTRAINT "anomalias_factura_id_facturas_id_fk" FOREIGN KEY ("factura_id") REFERENCES "public"."facturas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "archivos_drive" ADD CONSTRAINT "archivos_drive_sociedad_id_sociedades_id_fk" FOREIGN KEY ("sociedad_id") REFERENCES "public"."sociedades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "archivos_drive" ADD CONSTRAINT "archivos_drive_factura_id_facturas_id_fk" FOREIGN KEY ("factura_id") REFERENCES "public"."facturas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "facturas" ADD CONSTRAINT "facturas_sociedad_id_sociedades_id_fk" FOREIGN KEY ("sociedad_id") REFERENCES "public"."sociedades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "anomalias_clave" ON "anomalias" USING btree ("clave");--> statement-breakpoint
CREATE UNIQUE INDEX "facturas_unica" ON "facturas" USING btree ("sociedad_id","direccion","tercero_nif","numero");--> statement-breakpoint
CREATE UNIQUE INDEX "facturas_pdf" ON "facturas" USING btree ("pdf_sha256");--> statement-breakpoint
CREATE INDEX "facturas_fecha" ON "facturas" USING btree ("sociedad_id","fecha");