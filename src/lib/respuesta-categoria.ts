/**
 * Respuesta directa y tabla de precios de una categoría, común a los dos temas.
 *
 * Todo sale de los datos del sitio: los cursos con inscripción abierta, sus
 * subcategorías y el precio que la ficha da como precio a pagar hoy. Entre
 * países solo cambian el nombre, el precio y la moneda, porque es lo único que
 * cambia de verdad.
 */
import { sinVideo } from './formato-curso';
import { MODO_GLOBAL, basePais } from '@/lib/modo-sitio';
import type { Course } from './emdash-content';
import type { Country } from './countries';
import { duracionCurso } from './duracion';
import { importe } from './presentacion-v2';
import { importeParaOrdenar, type PrecioTarjeta } from './precio-tarjeta';

export interface FilaCategoria {
  id: string;
  titulo: string;
  href: string;
  descripcion: string;
  /** Nivel y, si está medida, duración real del vídeo. */
  detalle: string;
  precio: PrecioTarjeta | null;
}

export interface RespuestaCategoria {
  pregunta: string;
  respuesta: string;
  tituloTabla: string;
  filas: FilaCategoria[];
  /** Cupones que llevan los precios de la tabla (vacío = precios normales). */
  cupones: string[];
}

interface Entrada {
  /** Nombre del área sin el sufijo «Online». */
  area: string;
  pais: Pick<Country, 'code' | 'name' | 'hreflang' | 'usdRate' | 'currency'>;
  /** Solo los que están en venta (`enVenta` de `cursosParaListado`). */
  cursos: readonly Pick<Course, 'id' | 'data'>[];
  subcategorias: readonly { slug: string; name: string }[];
  precios: ReadonlyMap<string, PrecioTarjeta | null>;
}

/** «Cejas y pestañas» → «cejas y pestañas»; «IA para vender» se queda igual. */
const enFrase = (s: string) => /^\p{Lu}\p{Ll}/u.test(s) ? s[0]!.toLocaleLowerCase('es') + s.slice(1) : s;

/** «a, b y c», con «e» delante de i/hi. */
export function enumerar(partes: readonly string[]): string {
  if (partes.length < 2) return partes[0] ?? '';
  const ultima = partes.at(-1)!;
  return `${partes.slice(0, -1).join(', ')} ${/^h?i(?!e)/i.test(ultima) ? 'e' : 'y'} ${ultima}`;
}

/** `null` cuando ningún curso del área está en venta. */
export function respuestaDeCategoria({ area, pais, cursos, subcategorias, precios }: Entrada): RespuestaCategoria | null {
  if (!cursos.length) return null;
  const nombre = area.toLocaleLowerCase('es');
  const desde = MODO_GLOBAL ? 'desde cualquier país' : `desde ${pais.name}`;
  const texto = (valor: number, moneda: string) => importe(valor, moneda, pais.hreflang).texto;

  const temas = subcategorias.filter((s) => cursos.some((c) => c.data.subcategory === s.slug)).map((s) => enFrase(s.name));
  const que = cursos.length === 1
    ? `En Sably hay un curso de ${nombre} online que puedes tomar ${desde}: ${cursos[0]!.data.title}.`
    : `En Sably hay ${cursos.length} cursos de ${nombre} online que puedes tomar ${desde}${temas.length > 1 ? `: ${enumerar(temas)}` : ''}.`;

  const conPrecio = cursos.map((c) => precios.get(c.id)).filter((p): p is PrecioTarjeta => !!p);
  const menor = conPrecio.reduce<PrecioTarjeta | null>((min, p) =>
    !min || importeParaOrdenar(p, pais.usdRate, pais.currency) < importeParaOrdenar(min, pais.usdRate, pais.currency) ? p : min, null);
  const cuanto = !menor ? ''
    : `${cursos.length === 1 ? 'Hoy cuesta' : 'El precio de hoy va desde'} ${texto(menor.hoy, menor.moneda)}${menor.normal !== null && menor.cupon
      ? ` con el cupón ${menor.cupon}, que se aplica al inscribirte desde Sably; sin el cupón, ese curso cuesta ${texto(menor.normal, menor.moneda)}` : ''}.`;

  return {
    pregunta: `¿Dónde hacer cursos de ${nombre} online${MODO_GLOBAL ? ' en español' : ` en ${pais.name}`}?`,
    respuesta: [
      que, cuanto,
      cursos.some((c) => sinVideo(c.id)) ? 'Se estudian online, a tu ritmo, y el acceso es de por vida.' : 'Las clases son en video, las ves a tu ritmo y el acceso es de por vida.',
      'Al terminar, Hotmart emite un certificado digital de finalización.',
    ].filter(Boolean).join(' '),
    tituloTabla: `Precios de los cursos de ${nombre}${MODO_GLOBAL ? '' : ` en ${pais.name}`}`,
    filas: cursos.map((c) => ({
      id: c.id,
      titulo: c.data.title,
      href: `${basePais(pais.code)}/${c.id}/`,
      descripcion: c.data.shortDescription,
      detalle: [c.data.level, duracionCurso.larga(c.id)].filter(Boolean).join(' · '),
      precio: precios.get(c.id) ?? null,
    })),
    cupones: [...new Set(conPrecio.map((p) => p.cupon).filter((c): c is string => !!c))],
  };
}
