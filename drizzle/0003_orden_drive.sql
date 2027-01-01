CREATE TABLE "carpetas_drive" (
	"clave" text PRIMARY KEY NOT NULL,
	"drive_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "declaraciones" (
	"sociedad_id" text NOT NULL,
	"anio" integer NOT NULL,
	"t" integer NOT NULL,
	"cuota_devengada" bigint,
	"cuota_deducible" bigint,
	"resultado_iva" bigint,
	"retenciones" bigint,
	"autor" text NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "declaraciones_sociedad_id_anio_t_pk" PRIMARY KEY("sociedad_id","anio","t")
);
--> statement-breakpoint
CREATE TABLE "ejecuciones" (
	"id" serial PRIMARY KEY NOT NULL,
	"tipo" text NOT NULL,
	"origen" text NOT NULL,
	"inicio" timestamp with time zone NOT NULL,
	"fin" timestamp with time zone DEFAULT now() NOT NULL,
	"ok" boolean NOT NULL,
	"resumen" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"incidencias" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "indices_drive" (
	"clave" text PRIMARY KEY NOT NULL,
	"drive_id" text NOT NULL,
	"huella" text NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "archivos_drive" ADD COLUMN "apartado" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "facturas" ADD COLUMN "drive_orden" text;--> statement-breakpoint
ALTER TABLE "declaraciones" ADD CONSTRAINT "declaraciones_sociedad_id_sociedades_id_fk" FOREIGN KEY ("sociedad_id") REFERENCES "public"."sociedades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ejecuciones_tipo" ON "ejecuciones" USING btree ("tipo","fin");