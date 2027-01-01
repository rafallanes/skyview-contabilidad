CREATE TABLE "ingesta_intentos" (
	"clave" text PRIMARY KEY NOT NULL,
	"intentos" integer DEFAULT 0 NOT NULL,
	"error" text,
	"en_curso_hasta" timestamp with time zone DEFAULT now() NOT NULL
);
