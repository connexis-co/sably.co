import { MODO_GLOBAL } from '../modo-sitio';
import {
  CONSENT_COOKIE, CONSENT_MAX_AGE_S, CONSENT_OPTIONS_DEFAULT, CONSENT_STRICT_REGIONS, CONSENT_VERSION, consentModeDefaults,
  type ConsentOptions,
} from './format';

/** Solo en sably.co: sably.academy no lleva píxel de Meta y no debe descargar su script. */
const COLA_META = `if(!w.fbq){var n=w.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!w._fbq)w._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];n.held=1}`;
const META = `function meta(on){if(!C.t||!w.fbq)return;if(on){if(!metaOn&&w.fbq.held){metaOn=1;var s=d.createElement('script');s.async=1;s.src='https://connect.facebook.net/en_US/fbevents.js';d.head.appendChild(s)}else if(metaOn)w.fbq('consent','grant')}else if(metaOn)w.fbq('consent','revoke')}`;

/**
 * Script en línea del `<head>` (el primero, antes de cualquier etiqueta): Consent Mode v2 por defecto, lectura de la
 * respuesta guardada, bloqueo de Meta y Clarity hasta que haya permiso, y la parte interactiva del aviso (HTML y
 * CSS en banner.ts). Sin islas ni dependencias.
 *
 * Meta y Clarity viven como HTML personalizado dentro del contenedor de GTM, que Consent Mode no gobierna: se
 * adelantan sus colas. `fbq` (misma forma que el snippet oficial) hace que el snippet del contenedor no descargue
 * `fbevents.js`; sus init/track quedan en la cola y solo con publicidad aceptada se carga el script, que la vacía.
 * `clarity` arranca con `consentv2` denegado y su script (`clarity.ms/tag/…`), cuando el contenedor lo inserta, se
 * retiene hasta que se acepte la medición (se interceptan `insertBefore`/`appendChild` solo para esa URL y se restauran
 * al soltarlo). Aun con `consentv2` denegado Clarity manda datos sin cookies; por eso se retiene del todo.
 * `tags`: hay etiquetas de terceros en esta página (producción).
 *
 * Modo (panel → `ConsentOptions`): con «Discreto» o «Solo enlace» quien no ha respondido queda medido (Consent Mode
 * concedido, Meta y Clarity sueltos) y no ve letrero; con «Aviso completo», todo retenido y letrero. La excepción
 * europea decide por país: Google con `region` en el `consent default`; Meta, Clarity y el letrero con el país que da
 * `/cdn-cgi/trace` de Cloudflare (la página es la misma copia para todos, el país no puede ir en el HTML). Se guarda
 * en `sessionStorage` (`sably_pais`); si no se puede saber en 3 s, cuenta como Europa solo la ruta `/es/`. Mientras
 * no se sabe, Meta y Clarity esperan retenidos. Una elección guardada manda siempre.
 */
export function consentRuntimeScript(tags: boolean, options: ConsentOptions = CONSENT_OPTIONS_DEFAULT): string {
  const cfg = JSON.stringify({
    c: CONSENT_COOKIE, v: CONSENT_VERSION, age: CONSENT_MAX_AGE_S, t: tags, d: consentModeDefaults(options),
    m: options.mode, e: options.europe, r: CONSENT_STRICT_REGIONS,
  });
  return `(function(w,d,C){
var dl=w.dataLayer=w.dataLayer||[];
function gtag(){dl.push(arguments)}
if(!w.gtag)w.gtag=gtag;
function sig(b){return b?'granted':'denied'}
function read(){var m=new RegExp('(?:^|;\\\\s*)'+C.c+'=([^;]*)').exec(d.cookie),p;try{p=m&&/^(\\d{1,4})\\.([01])\\.([01])\\.(\\d{1,12})$/.exec(decodeURIComponent(m[1]))}catch(e){}
if(!p)return null;var n=Math.floor(Date.now()/1000),at=+p[4];if(+p[1]<C.v||at>n+300||n-at>C.age)return null;return{a:p[2]==='1',m:p[3]==='1',at:at}}
function upd(c){return{ad_storage:sig(c.m),ad_user_data:sig(c.m),ad_personalization:sig(c.m),analytics_storage:sig(c.a)}}
/* strict: a este visitante le toca el aviso completo (true), no (false) o aún no se sabe su país (null). */
var ch=read(),metaOn=0,strict=C.m==='completo'?true:C.e?null:false,later=[],cc=null;
function eff(){return ch||(strict===false?{a:1,m:1}:null)}
C.d.forEach(function(x){gtag('consent','default',x)});gtag('set','ads_data_redaction',true);gtag('set','url_passthrough',true);
if(ch)gtag('consent','update',upd(ch));
if(strict===null){try{cc=sessionStorage.getItem('sably_pais')}catch(e){}if(cc&&/^[A-Z]{2}$/.test(cc))strict=C.r.indexOf(cc)>-1}
var e0=eff();
if(C.t){
${MODO_GLOBAL ? '' : COLA_META}
if(!w.clarity)w.clarity=function(){(w.clarity.q=w.clarity.q||[]).push(arguments)};
w.clarity('consentv2',{ad_Storage:sig(e0&&e0.m),analytics_Storage:sig(e0&&e0.a)});
if(!(e0&&e0.a)){var held=[],ins=Node.prototype.insertBefore,app=Node.prototype.appendChild,hold=function(f){return function(el){if(el&&el.tagName==='SCRIPT'&&/clarity\\.ms\\/tag\\//.test(el.src||'')){held.push([f,this,arguments]);return el}return f.apply(this,arguments)}};
Node.prototype.insertBefore=hold(ins);Node.prototype.appendChild=hold(app);
w.sablyReleaseClarity=function(){Node.prototype.insertBefore=ins;Node.prototype.appendChild=app;w.sablyReleaseClarity=null;held.splice(0).forEach(function(h){h[0].apply(h[1],h[2])})}}}
${MODO_GLOBAL ? 'function meta(){}' : META}
function tags(c){if(!C.t)return;w.clarity('consentv2',{ad_Storage:sig(c.m),analytics_Storage:sig(c.a)});if(c.a&&w.sablyReleaseClarity)w.sablyReleaseClarity();meta(c.m)}
function wipe(re){var h=location.hostname.split('.'),ds=[''];for(var i=0;i<h.length-1;i++)ds.push('; Domain='+(i?'.':'')+h.slice(i).join('.'));
d.cookie.split(';').forEach(function(x){var k=x.split('=')[0].trim();if(re.test(k))ds.forEach(function(dm){d.cookie=k+'=; Max-Age=0; Path=/'+dm})})}
function apply(c,keep){var prev=eff();ch={a:!!c.a,m:!!c.m,at:Math.floor(Date.now()/1000)};
try{d.cookie=C.c+'='+C.v+'.'+(ch.a?1:0)+'.'+(ch.m?1:0)+'.'+ch.at+'; Max-Age='+C.age+'; Path=/; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'')}catch(e){}
gtag('consent','update',upd(ch));dl.push({event:'sably_consent_update',analytics_storage:sig(ch.a),ad_storage:sig(ch.m)});
tags(ch);if(C.t&&prev&&prev.a&&!ch.a){w.clarity('consent',false);wipe(/^(_ga|_gid|_gat|_clck|_clsk)/)}
if(prev&&prev.m&&!ch.m)wipe(/^(_gcl_|_gac_|_fbp|_fbc)/);
d.dispatchEvent(new CustomEvent('sably:consent',{detail:{analytics:ch.a,ads:ch.m}}))}
/* País resuelto: fuera de la zona y sin respuesta, se suelta todo; dentro, se refuerza el denegado por si Google
   ubicó al visitante en otro país. Se avisa con sably:consent-ready (lo espera el píxel de OpenAI). */
function settle(v){if(strict!==null)return;strict=v;if(!ch){if(v)gtag('consent','update',upd({a:0,m:0}));else tags({a:1,m:1});d.dispatchEvent(new CustomEvent('sably:consent-ready',{detail:{analytics:!v,ads:!v}}))}later.splice(0).forEach(function(f){f()})}
if(strict===null){var fb=function(){settle(/^\\/es(\\/|$)/.test(location.pathname))};setTimeout(fb,3000);
try{fetch('/cdn-cgi/trace',{credentials:'omit',cache:'no-store'}).then(function(r){return r.ok?r.text():''}).then(function(t){var m=/(?:^|\\n)loc=([A-Z]{2})\\s/.exec(t+'\\n'),k=m&&m[1];if(!k||k==='XX')return fb();try{sessionStorage.setItem('sably_pais',k)}catch(e){}settle(C.r.indexOf(k)>-1)},fb)}catch(e){fb()}}
if(e0)meta(e0.m);
w.sablyConsent={get:function(){var c=eff();return c?{analytics:c.a,ads:c.m}:null},set:function(c){apply({a:c&&c.analytics,m:c&&c.ads})},open:function(){d.dispatchEvent(new Event('sably:consent-open'))}};
/* Interfaz: el aviso es HTML (body:end) oculto hasta saber que a este visitante le toca y no ha respondido. */
function ui(){var box=d.getElementById('sbc'),dlg=d.getElementById('sbc-dlg');if(!box||!dlg)return;
var ca=d.getElementById('sbc-a'),cm=d.getElementById('sbc-m'),live=d.getElementById('sbc-live'),back=null;
function need(){return !ch&&strict===true}
function show(v){box.hidden=!v;if(v){box.removeAttribute('data-arriba');place()}else d.documentElement.style.removeProperty('--sbc-wa')}
/* Que el aviso y el icono no tapen la compra, el WhatsApp ni el foco del teclado (WCAG 2.2, 2.4.11). Todo se mueve
   con translate (sin CLS): el aviso pasa arriba, bajo la cabecera, si abajo tapa la compra o el foco; el WhatsApp sube
   sobre el aviso; el icono se aparta mientras tape algo. */
var ico=d.getElementById('sbc-ico'),raf=0;
function vis(el){if(!el||el.hidden)return null;var st=getComputedStyle(el);if(st.display==='none'||st.visibility==='hidden')return null;var r=el.getBoundingClientRect();return r.width&&r.height?r:null}
function hit(a,b){return!!(a&&b&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)}
function pinned(el){for(;el&&el!==d.body;el=el.parentElement){var q=getComputedStyle(el).position;if(q==='fixed'||q==='sticky')return true}return false}
function focused(){var a=d.activeElement;return a&&a!==d.body&&a.closest&&!a.closest('#sbc,#sbc-dlg,#sbc-ico')?a:null}
function guarded(){var out=[],f=focused();if(f)out.push(vis(f));d.querySelectorAll('a[data-pago],[data-cta-hotmart]').forEach(function(e){if(!pinned(e))out.push(vis(e))});return out.filter(Boolean)}
function clash(r,list){return list.some(function(t){return hit(r,t)})}
function topEdge(){var m=8;[12,innerWidth/2,innerWidth-12].forEach(function(x){d.elementsFromPoint(x,2).forEach(function(e){if(e===box||box.contains(e))return;for(var el=e;el&&el!==d.body&&el!==d.documentElement;el=el.parentElement){var q=getComputedStyle(el).position;if(q==='fixed'||q==='sticky'){var r=el.getBoundingClientRect();if(r.bottom<240)m=Math.max(m,r.bottom+8);break}}})});return m}
function rect(t){var l=box.offsetLeft,w=box.offsetWidth;return{left:l,right:l+w,top:t,bottom:t+box.offsetHeight}}
function place(){raf=0;if(dlg.open)return;var list=guarded(),f=focused();
if(ico){var ri=vis(ico)||(ico.hasAttribute('data-aparte')&&ico.getBoundingClientRect());ico.toggleAttribute('data-aparte',d.activeElement!==ico&&!!(ri&&ri.width&&clash(ri,list)))}
if(box.hidden)return;
var was=box.hasAttribute('data-arriba');if(was)box.removeAttribute('data-arriba');var db=box.getBoundingClientRect(),down={left:db.left,right:db.right,top:db.top,bottom:db.bottom},top=topEdge(),up=rect(top),cu=clash(up,list),cd=clash(down,list);
/* El foco manda: va al borde que no lo tapa. Si no decide, se queda donde está mientras no tape la compra. */
var ff=f?[vis(f)].filter(Boolean):[],fu=clash(up,ff),fd=clash(down,ff);
var useUp=fu!==fd?fd:was?!(cu&&!cd):cd&&!cu;
box.toggleAttribute('data-arriba',useUp);if(useUp)box.style.setProperty('--sbc-ty',(top-box.offsetTop)+'px');
var at=useUp?up:down,wa=d.getElementById('sably-whatsapp')||d.querySelector('[data-wa-float]'),rw=vis(wa),cur=parseFloat(d.documentElement.style.getPropertyValue('--sbc-wa'))||0,wl=0;
if(rw&&!useUp){var b0=rw.bottom+cur;if(rw.left<at.right&&rw.right>at.left&&b0>at.top-8)wl=b0-at.top+8}
wl?d.documentElement.style.setProperty('--sbc-wa',wl+'px'):d.documentElement.style.removeProperty('--sbc-wa');
if(f&&clash(at,[vis(f)].filter(Boolean))&&!useUp){var rf=f.getBoundingClientRect();w.scrollBy({top:rf.bottom-at.top+12,behavior:'instant'})}}
function later2(){if(!raf)raf=requestAnimationFrame(place)}
if(w.MutationObserver)new MutationObserver(later2).observe(d.body,{subtree:true,attributes:true,attributeFilter:['data-oculta','hidden']});w.addEventListener('scroll',later2,{passive:true});w.addEventListener('resize',later2);d.addEventListener('focusin',function(){requestAnimationFrame(place)});d.addEventListener('focusout',later2);
later2();
function done(c){apply(c);show(false);if(dlg.open)dlg.close();live.textContent=live.getAttribute('data-msg');if(back&&back.focus&&d.contains(back))back.focus();back=null}
function open(from){back=from||d.activeElement;var c=eff();ca.checked=!!(c&&c.a);cm.checked=!!(c&&c.m);
dlg.querySelectorAll('[data-sbc-off]').forEach(function(el){el.textContent=el.getAttribute(need()?'data-sbc-off':'data-sbc-on')});show(false);if(!dlg.open)dlg.showModal()}
if(need())show(true);else if(strict===null)later.push(function(){if(need()&&!dlg.open)show(true)});
d.addEventListener('click',function(e){var t=e.target&&e.target.closest?e.target.closest('[data-sbc],[data-sably-consent-open]'):null;if(!t)return;
if(t.hasAttribute('data-sably-consent-open')){e.preventDefault();open(t);return}
var a=t.getAttribute('data-sbc');
if(a==='accept')done({a:1,m:1});else if(a==='reject')done({a:0,m:0});else if(a==='prefs')open(t);else if(a==='save')done({a:ca.checked,m:cm.checked});
else if(a==='all')done({a:1,m:1});else if(a==='close')dlg.close()});
d.addEventListener('sably:consent-open',function(){open()});
dlg.addEventListener('click',function(e){if(e.target===dlg)dlg.close()});
dlg.addEventListener('close',function(){if(need())show(true);if(back&&back.focus&&d.contains(back))back.focus();back=null})}
d.readyState==='loading'?d.addEventListener('DOMContentLoaded',ui):ui()
})(window,document,${cfg});`;
}
