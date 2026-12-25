import { ORIGEN_VENTA } from './modo-sitio';

// Clasificación de la llegada directa a la ficha. No persistir identificadores de campaña,
// datos de URL arbitrarios ni atribuir al último anuncio las visitas directas posteriores.
export function checkoutChannel(href: string, page: string, referrer: string, consent: boolean): string {
  if (!consent) return href;
  try {
    const target = new URL(href);
    if (target.protocol !== 'https:' || !['hotm.art','hotm.io','go.hotmart.com','pay.hotmart.com'].includes(target.hostname)) return href;
    if (target.searchParams.get('src') !== ORIGEN_VENTA.src) return href;
    const params = new URL(page).searchParams;
    const source = params.get('utm_source')?.toLowerCase();
    const medium = params.get('utm_medium')?.toLowerCase();
    const ref = referrer ? new URL(referrer).hostname : '';
    let channel = '';
    if (source === 'chatgpt_ads' && medium === 'cpc') channel = 'oaads';
    else if (source === 'meta' && medium === 'paid_social') channel = 'meta';
    else if (!medium || ['organic','referral','ai-assistant'].includes(medium)) {
      if (source === 'chatgpt.com' || (!source && /^(chatgpt\.com|chat\.openai\.com)$/.test(ref))) channel = 'chatgpt';
    }
    if (!channel) return href;
    const variant = params.get('utm_content') || '';
    const previous = target.searchParams.get('sck') || '';
    if (/(^|\|)ch~/.test(previous)) return href;
    const sck = [previous, 'ch~'+channel, channel === 'meta' && /^ene27_[abc]$/.test(variant) ? 'ad~'+variant : ''].filter(Boolean).join('|');
    if (sck.length > 300) return href;
    target.searchParams.set('sck',sck);
    return target.href;
  } catch { return href; }
}
