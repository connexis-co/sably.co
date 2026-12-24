/**
 * Lado del navegador de las piezas de promoción: la barra y el bloque del tema
 * clásico (PromoBanner.astro) y la barra, la banda, la franja y la tarjeta del
 * megamenú del tema V2 (`data-promo-v2`). Antes vivía dentro de PromoBanner;
 * se sacó aquí para que los dos temas compartan la misma regla sin copiarla.
 *
 * El servidor ya pintó la promoción vigente. Esto la vuelve a pedir porque el
 * HTML puede venir de la caché del borde: la confirma, la cambia o la retira,
 * pone el cupón en los enlaces de pago y arranca la cuenta atrás si la campaña la enseña.
 *
 * Al vencer la campaña con la página abierta hace el relevo: pinta la que sigue (en `proximas` de la respuesta, o
 * preguntando otra vez) y solo retira los avisos si no sigue ninguna. Así no hay un rato sin aviso entre dos campañas.
 */
import { rutaPais } from './modo-sitio';
import {
  campaignDePromocion,
  cargarPromos,
  formatCountdown,
  mejorPromocion,
  msRestantes,
  type PromoCampaign,
  type Promocion,
  type PromoTheme,
} from '@/lib/promo';
import { fechaCorta, textoHasta } from '@/lib/cuenta-atras';
import { alVencer } from '@/lib/cupon-enlace';
import { cerrarBarraSuave } from './barra-cierre';

type Pintable = Omit<PromoCampaign, 'endsAt'> & { endsAt: string | null };

const CLAVE_CERRADA = 'sably:promo-cerrada';

/** La campaña que dejó pintada el servidor (o un pintado anterior), si hay. */
const pintada = (el: HTMLElement): Pintable | null => {
  try {
    return el.dataset.promoSsr ? (JSON.parse(el.dataset.promoSsr) as Pintable) : null;
  } catch {
    return null;
  }
};

/** Pone o quita las clases de un tema en los mismos nodos, en ambas variantes del clásico. */
function aplicarTema(el: HTMLElement, tema: PromoTheme, accion: 'add' | 'remove'): void {
  // Las piezas V2 tienen su propio aspecto (banda «Noche»): el tema de la campaña no las pinta.
  if (el.dataset.promoV2 !== undefined) return;
  const op = (n: Element, cls?: string) => cls && n.classList[accion](...cls.split(' '));
  const en = (sel: string, cls?: string) => el.querySelectorAll(sel).forEach((n) => op(n, cls));
  op(el, tema.fondo);
  op(el, tema.texto);
  // El CSS base fija `color` en h1..h4, y una regla explícita gana a la
  // herencia del contenedor: sin esto el titular sale azul marino sobre el
  // fondo negro de Black Friday y no se lee.
  en('h2', tema.texto);
  en('[data-promo-filete]', tema.filete);
  en('[data-u],[data-caja],[data-promo-cupon]', tema.caja);
  en('[data-promo-pct],[data-promo-cta]', tema.acento);
}

const cerradaEnSesion = (id: string) => {
  try { return sessionStorage.getItem(CLAVE_CERRADA) === id; } catch { return false; }
};

let iniciado = false;

export function iniciarPromos(): void {
  if (iniciado) return;
  iniciado = true;
  const nodos = document.querySelectorAll<HTMLElement>('[data-promo-barra],[data-promo-bloque],[data-promo-v2]');
  /* En una página de un creador sin cupón el banner NO se pinta.
     No es solo que el descuento no aplique: anunciar «−50%» donde el checkout
     cobra la tarifa entera es discrepancia entre anuncio y destino, y eso Meta
     lo penaliza y Google puede desaprobar el anuncio. */
  if (!nodos.length || document.body.hasAttribute('data-sin-cupon')) return;
  const pais = document.body.dataset.country ?? document.documentElement.lang?.split('-')[1]?.toLowerCase() ?? 'co';
  const urlKey = new URLSearchParams(location.search).get('promo');
  const proveedor = document.body.dataset.proveedor ?? 'masterclasses';

  // El slug del curso sale de la ruta: /<pais>/[ciudad/]<slug>/. Sirve para el
  // alcance por curso (incluir/excluir) de las promociones del panel.
  const tramos = location.pathname.split('/').filter(Boolean);
  const courseSlug = tramos.find((t) => t.startsWith('curso-'));

  // Copiar el cupón de un toque (un solo manejador para todas las piezas).
  document.addEventListener('click', async (evento) => {
    const objetivo = evento.target as Element;
    const cerrar = objetivo.closest<HTMLElement>('[data-promo-cerrar]');
    if (cerrar) {
      const pieza = cerrar.closest<HTMLElement>('[data-promo-v2]');
      if (pieza) {
        pieza.hidden = true;
        // `data-al-cerrar="vista"` (ajuste del panel): vuelve en la página siguiente. No `data-cierre`:
        // BarraFija.astro lo busca para la sección de cierre de la ficha y tomaba esta barra.
        if (pieza.dataset.alCerrar !== 'vista') {
          try { sessionStorage.setItem(CLAVE_CERRADA, pintada(pieza)?.id ?? ''); } catch { /* sin almacenamiento: solo esta vista */ }
        }
        // La barra de arriba de V2 se va sin que la cabecera salte (E4); el resto, de golpe como siempre.
        if (pieza.dataset.promoV2 === 'barra') cerrarBarraSuave(pieza);
        else pieza.hidden = true;
      }
      return;
    }
    const boton = objetivo.closest<HTMLElement>('[data-promo-cupon]');
    const pieza = boton?.closest<HTMLElement>('[data-promo-barra],[data-promo-bloque],[data-promo-v2]');
    const promo = pieza && pintada(pieza);
    if (!boton || !promo) return;
    try {
      await navigator.clipboard.writeText(promo.couponCode);
    } catch {
      return; // Sin permiso de portapapeles el código sigue visible para copiarlo.
    }
    const aviso = boton.querySelector<HTMLElement>('[data-promo-copiado]');
    const texto = boton.querySelector<HTMLElement>('[data-promo-copiar-texto]');
    aviso?.classList.remove('hidden');
    if (texto) texto.textContent = 'Copiado';
    // Marca ✓ que aparece y se va (E1, CSS en el tema V2) y aviso para lectores de pantalla.
    boton.dataset.copiado = '';
    const vivo = pieza.querySelector<HTMLElement>('[data-promo-aviso-vivo]');
    if (vivo) vivo.textContent = `Cupón ${promo.couponCode} copiado`;
    setTimeout(() => {
      aviso?.classList.add('hidden');
      if (texto) texto.textContent = 'Copiar';
      delete boton.dataset.copiado;
      if (vivo) vivo.textContent = '';
    }, 1800);
  });

  // EmDash es la fuente del calendario. Sin promoción vigente no se anuncia descuento.
  const ctx = { countryCode: pais, proveedor, courseSlug, urlKey };
  const retirar = () => nodos.forEach((el) => { pararReloj(el); el.hidden = true; });
  /** Pinta la que toca ahora y deja programado su relevo. `false` si no hay ninguna. */
  const aplicar = (promos: Promocion[]): boolean => {
    const p = mejorPromocion(promos, ctx);
    if (!p) return false;
    const campana = campaignDePromocion(p);
    nodos.forEach((el) => pintar(el, campana));
    if (p.hasta != null) alVencer(p.hasta, () => void relevar(promos));
    return true;
  };
  const relevar = async (conocidas: Promocion[]) => {
    if (aplicar(conocidas)) return;
    // La página lleva abierta más que el aviso previo de la API: se pregunta antes de retirar nada.
    if (!aplicar((await cargarPromos(true)) ?? [])) retirar();
  };

  void cargarPromos().then((promos) => {
    if (promos) {
      if (!aplicar(promos)) retirar();
      return;
    }
    // Sin respuesta no se sabe si cambió: se queda lo del servidor, con reloj si lo lleva, hasta su fecha de fin.
    let fin = 0;
    nodos.forEach((el) => {
      const previa = pintada(el);
      if (!previa) return;
      pintar(el, previa);
      if (previa.endsAt) fin = Date.parse(previa.endsAt);
    });
    alVencer(fin, () => void relevar([]));
  });
}

function pararReloj(el: HTMLElement): void {
  if (el.dataset.tick) clearInterval(Number(el.dataset.tick));
  delete el.dataset.tick;
}

/**
 * Relevo en la ficha abierta: la línea del resumen de compra nombra la campaña y su fecha (las pintó el servidor).
 * Solo si la nueva lleva el mismo cupón que aplica la caja; el precio y el enlace los gobierna la caja.
 */
function relevarResumen(promo: Pintable): void {
  const linea = document.querySelector<HTMLElement>('[data-resumen-compra] > p[data-cierre-promo]');
  if (!linea || document.querySelector<HTMLElement>('#compra')?.dataset.codigo !== promo.couponCode) return;
  const hasta = promo.endsAt ? ` · ${textoHasta(Date.parse(promo.endsAt)).replace(/^H/, 'h')}.` : '';
  linea.textContent = `${promo.label} · cupón ${promo.couponCode} aplicado${hasta}`;
}

function pintar(el: HTMLElement, promo: Pintable): void {
  const tema = promo.theme;
  const poner = (sel: string, txt: string) =>
    el.querySelectorAll<HTMLElement>(sel).forEach((n) => (n.textContent = txt));

  // La caché del borde puede traer otra campaña pintada: primero se retira su tema.
  const previa = pintada(el);
  if (previa?.theme && previa.id !== promo.id) aplicarTema(el, previa.theme, 'remove');
  if (previa && previa.id !== promo.id) relevarResumen(promo);
  if (tema) aplicarTema(el, tema, 'add');
  el.dataset.promoSsr = JSON.stringify(promo);

  poner('[data-promo-gorro]', promo.label);
  poner('[data-promo-titular]', promo.titular ?? promo.label);
  poner('[data-promo-pct]', `−${promo.discountPct}%`);
  poner('[data-promo-pct-v2]', `${promo.discountPct} %`);
  poner('[data-promo-codigo]', promo.couponCode);
  el.querySelectorAll<HTMLElement>('[data-promo-fin]').forEach((n) => {
    n.hidden = !promo.endsAt;
    const fecha = n.querySelector<HTMLElement>('[data-promo-fecha]');
    if (fecha && promo.endsAt) fecha.textContent = fechaCorta(Date.parse(promo.endsAt));
  });

  // El cupón se añade a TODOS los CTA de pago de la página, no solo a los de
  // la ficha de curso: este código vive en el layout, así que también cubre las
  // páginas de homologaciones, que no llevan la ficha y por tanto se quedaban
  // sin cupón mientras el banner lo anunciaba.
  /* Salvo en la ficha V2 (`data-cupon-propio`): su caja de compra pone y quita el cupón
     de sus enlaces, y la barra no debe reponerlo si el comprador lo quitó. */
  if (!document.body.hasAttribute('data-cupon-propio')) document.querySelectorAll<HTMLAnchorElement>('a[data-cta-hotmart]').forEach((a) => {
    try {
      const url = new URL(a.href);
      /* Solo enlaces de pago de Hotmart: las homologaciones marcan con data-cta-hotmart
         su botón de WhatsApp, que no lleva cupón. */
      if (!/(^|\.)hotm(art)?\.(io|art|com)$/.test(url.hostname)) return;
      url.searchParams.set('offDiscount', promo.couponCode);
      a.href = url.toString();
    } catch {
      /* href no parseable: mejor dejar el enlace de pago intacto. */
    }
  });

  const cta = el.querySelector<HTMLAnchorElement>('[data-promo-cta]');
  if (cta) cta.href = rutaPais(document.body.dataset.country ?? document.documentElement.lang?.split('-')[1]?.toLowerCase() ?? 'co', '/cursos/');

  const fin = promo.endsAt ? Date.parse(promo.endsAt) : null;
  const v2 = el.dataset.promoV2 !== undefined;
  pararReloj(el);
  if (msRestantes(promo, new Date()) <= 0) { el.hidden = true; return; }
  // La barra V2 que se cerró en esta sesión no vuelve a salir en cada página.
  el.hidden = v2 && el.dataset.promoV2 === 'barra' && el.dataset.alCerrar !== 'vista' && cerradaEnSesion(promo.id);

  /* Contador o fecha en texto («Mostrar reloj» de la campaña). La página puede traer del servidor un contador que la
     campaña de ahora no enseña, o al revés: sin contador en el HTML queda la fecha. Sin fecha de fin, ninguno. */
  const relojes = el.querySelectorAll<HTMLElement>('[data-promo-con-reloj],[data-promo-reloj]');
  const corre = fin !== null && promo.mostrarReloj !== false && relojes.length > 0;
  relojes.forEach((n) => { n.hidden = !corre; });
  el.querySelectorAll<HTMLElement>('[data-promo-hasta]').forEach((n) => {
    n.hidden = corre || fin === null;
    if (fin !== null) n.textContent = textoHasta(fin);
  });
  if (!corre) return;
  el.querySelectorAll('[data-promo-reloj][aria-label]').forEach((n) => n.setAttribute('aria-label', `Termina el ${fechaCorta(fin)}, hora de Colombia`));

  const unidades = el.querySelectorAll<HTMLElement>('[data-u]');
  const tick = (): void => {
    // Al llegar a cero se queda en 00:00:00 el instante que tarda el relevo (iniciarPromos), que cambia o retira el aviso.
    const ms = msRestantes(promo, new Date());
    const t = formatCountdown(ms);
    unidades.forEach((n) => {
      n.textContent = t[n.dataset.u as 'd' | 'h' | 'm' | 's'];
    });
    if (ms <= 0) pararReloj(el);
  };
  el.dataset.tick = String(setInterval(tick, 1000));
  tick();
}
