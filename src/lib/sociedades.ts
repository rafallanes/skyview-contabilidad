import type { Sociedad } from "@/db/schema";

/**
 * Sociedades del grupo. Las carpetas de Drive son las del cierre de 2026;
 * se pueden cambiar en la base de datos sin tocar el código.
 */
export const SOCIEDADES: Sociedad[] = [
  {
    id: "iberia",
    nombre: "SkyView Iberia SL",
    nif: "B87205951",
    tipo: "sl",
    driveRecibidas: "1NAAzjqSe0vX4cQ5LliTF2igrxN9mgJuK",
    driveEmitidas: "1W0MV1zqOxie_RL14MGdtBLqGofZY0Z_9",
    activa: true,
  },
  {
    id: "ideas",
    nombre: "SkyView Ideas SL",
    nif: "B88253216",
    tipo: "sl",
    driveRecibidas: "1_bTrQnDD6PWqNe5OQjHBW0x8yI-NTp87",
    driveEmitidas: "196qqwUET6VqcwE1tdojr4uB7FYbFXcB1",
    activa: true,
  },
  {
    id: "brabbo",
    nombre: "Brabbo Ideas SL",
    nif: "B87569471",
    tipo: "sl",
    driveRecibidas: "1bCuLsNspG46Mykom5t9iLpqacu5IvkWE",
    driveEmitidas: "1NN_5gkUEOe1OpyrSQJA1c2unRx7E39ew",
    activa: true,
  },
  {
    id: "rafa",
    nombre: "Rafael Llanes Ontiveros (autónomo)",
    nif: "50855729S",
    tipo: "autonomo",
    driveRecibidas: "1ISpfw2e3SEWjvsnBCgfY0Y5eSlCWOtz0",
    driveEmitidas: "1a5JHcSa-_VLlQPNYd9X4CUYUgopYAvLA",
    activa: true,
  },
];

export const SOCIEDAD_IDS = SOCIEDADES.map((s) => s.id);
