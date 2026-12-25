/// <reference types="astro/client" />
/// <reference types="emdash/locals" />
import type { ContentSeo } from 'emdash';

declare global {
  namespace App {
    interface Locals {
      sablyContent?: { collection: string; id: string; slug?: string };
      sablySeo?: ContentSeo;
      /** Tema de esta petición (src/lib/ajustes-tema.ts), resuelto una sola vez. */
      sablyTema?: import('./lib/ajustes-tema').TemaDeLaPeticion;
      /** Modo global (sably.academy): país de la visita, que decide precio y moneda (src/lib/pais-visita.ts). */
      sablyPais?: string;
      /** Modo global: país real de quien compra, para el `countrycode` de Hotmart (ISO, mayúsculas). */
      sablyComprador?: string;
      sablyCuenta?: import('./lib/cuenta/ajustes').EstadoCuenta;
    }
  }
}
export {};
