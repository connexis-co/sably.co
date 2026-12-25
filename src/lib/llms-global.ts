import destacados from '@/data/academy/cursos-destacados.json';
import type { BlogPost, Course } from './emdash-content';
import { docenteReal, verboImparte } from './docente';
import { LUGAR_GLOBAL, NOMBRE_SITIO } from './modo-sitio';
import { conConstancia } from './vocabulario';

/** llms.txt y llms-full.txt de sably.academy. Solo datos que están en las fichas: lo que falta no se nombra. */
export interface DatosLlms {
  sitio: string;
  /** Cursos con inscripción abierta. */
  cursos: Course[];
  /** Cursos publicados con la venta en pausa. */
  enPausa: Course[];
  areas: { slug: string; name: string; description: string }[];
  /** Guías indexables. */
  guias: BlogPost[];
}

const NIVEL: Record<string, string> = { Principiante: 'desde cero', 'Todos los niveles': 'para todos los niveles', Intermedio: 'nivel intermedio', Avanzado: 'nivel avanzado' };
const frase = (t: string) => conConstancia(t).replace(/\s+/g, ' ').trim();
const conPunto = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

export function lineaDeCurso(c: Course, sitio: string): string {
  const docente = docenteReal(c.data.instructor);
  const nivel = NIVEL[c.data.level];
  const datos = [docente && `${verboImparte(docente.nombre)} ${docente.nombre}.`, nivel && `Curso ${nivel}.`].filter(Boolean).join(' ');
  return `- [${c.data.title}](${sitio}/${c.id}/): ${conPunto(frase(c.data.shortDescription))}${datos ? ` ${datos}` : ''}`;
}
const lineaDeGuia = (g: BlogPost, sitio: string) => `- [${g.data.title}](${sitio}/blog/${g.id}/): ${conPunto(frase(g.data.description))}`;

const cabecera = (d: DatosLlms) => `# ${NOMBRE_SITIO}

> Plataforma de educación online en español para aprender oficios y habilidades prácticas. Reúne ${d.cursos.length} cursos
> con inscripción abierta, de creadores independientes, para ${LUGAR_GLOBAL}.

## Cómo funciona
- Las clases son online y en español; cada curso lo dicta su creador y se estudia al ritmo de cada persona.
- La inscripción y el pago se hacen en Hotmart. Se paga una vez y el acceso es de por vida.
- Garantía de satisfacción de 7 días.
- Al terminar, Hotmart emite un certificado digital de finalización. No es un título oficial ni una licencia para ejercer.
- Cada curso tiene una sola dirección para todos los países. El precio aparece en la moneda de quien visita o en dólares; vale el que muestra la ficha.
- Sably puede recibir una comisión por la inscripción.
`;

export function llmsBreve(d: DatosLlms): string {
  const porId = new Map(d.cursos.map((c) => [c.id, c]));
  const elegidos = destacados.cursos.flatMap((id) => porId.get(id) ?? []);
  return `${cabecera(d)}
## Cursos más buscados
${elegidos.map((c) => lineaDeCurso(c, d.sitio)).join('\n')}

## Áreas
${d.areas.map((a) => `- [${a.name}](${d.sitio}/cursos/${a.slug}/): ${a.description}`).join('\n')}

## Guías gratuitas
${d.guias.map((g) => lineaDeGuia(g, d.sitio)).join('\n')}

## Sobre Sably
- [Quiénes somos](${d.sitio}/nosotros/)
- [Contacto](${d.sitio}/contacto/)
- [Todos los cursos](${d.sitio}/cursos/)

## Optional
- [Los ${d.cursos.length} cursos, uno por uno](${d.sitio}/llms-full.txt)
- [Mapa del sitio en XML](${d.sitio}/sitemap.xml)
`;
}

export function llmsCompleto(d: DatosLlms): string {
  const areas = d.areas.map((a) => {
    const suyos = d.cursos.filter((c) => c.data.category === a.slug);
    return suyos.length ? `## ${a.name}\n${suyos.map((c) => lineaDeCurso(c, d.sitio)).join('\n')}\n` : '';
  }).filter(Boolean);
  const pausa = d.enPausa.length ? `## Con la inscripción en pausa\n${d.enPausa.map((c) => lineaDeCurso(c, d.sitio)).join('\n')}\n` : '';
  return [cabecera(d), ...areas, pausa, `## Guías gratuitas\n${d.guias.map((g) => lineaDeGuia(g, d.sitio)).join('\n')}\n`].filter(Boolean).join('\n');
}
