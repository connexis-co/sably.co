/** Campaña editorial acotada. Al vencer se recupera el texto permanente sin cambiar URL ni título. */
export const inicioTemporada = Date.parse('2026-12-12T00:00:00-05:00');
export const finTemporada = Date.parse('2027-03-01T00:00:00-05:00');

export function temporadaCatalogo(pais: string, nombre: string, ahora = Date.now()) {
  if (!['co', 'mx'].includes(pais) || ahora < inicioTemporada || ahora >= finTemporada) return null;
  return {
    descripcion: `Compara cursos online en ${nombre} para empezar en 2027. Revisa el temario, el nivel, los precios y las condiciones de acceso antes de inscribirte.`,
    entrada: '¿Qué quieres aprender en 2027?',
    fin: finTemporada,
  };
}
