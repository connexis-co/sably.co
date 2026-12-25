/**
 * Cursos que su creador entrega para leer, sin lecciones en vídeo. Solo cuenta en el modo global (sably.academy): en
 * sably.co la ficha sigue igual hasta que JP decida.
 */
import { MODO_GLOBAL } from './modo-sitio';

const SIN_VIDEO: ReadonlySet<string> = new Set([
  'curso-de-peluqueria', // PDF y evaluaciones, según su creador (hotmart.com, producto B28818422Q; leído el 24-dic-2026)
]);

export const sinVideo = (cursoId: string | undefined): boolean => MODO_GLOBAL && cursoId !== undefined && SIN_VIDEO.has(cursoId);

/** Lo que se dice de ellos donde los demás dicen «Lecciones en vídeo, a tu ritmo.». */
export const FORMATO_LECTURA = 'Material para leer, a tu ritmo';
