CREATE TABLE "comentarios" (
	"id" serial PRIMARY KEY NOT NULL,
	"factura_id" integer NOT NULL,
	"autor" text NOT NULL,
	"accion" text NOT NULL,
	"texto" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "facturas" ADD COLUMN "gestoria" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "comentarios" ADD CONSTRAINT "comentarios_factura_id_facturas_id_fk" FOREIGN KEY ("factura_id") REFERENCES "public"."facturas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comentarios_factura" ON "comentarios" USING btree ("factura_id");