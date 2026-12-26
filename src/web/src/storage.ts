// Sin cuentas: las claves de gestión viven en este navegador.
export interface SavedLink {
  slug: string;
  key: string;
}

const STORAGE_KEY = 'atajo.links';

export function savedLinks(): SavedLink[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(value)
      ? value.filter((v): v is SavedLink => typeof v?.slug === 'string' && typeof v?.key === 'string')
      : [];
  } catch {
    return [];
  }
}

function write(links: SavedLink[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(links.slice(0, 100)));
  } catch {
    // Almacenamiento bloqueado: el enlace privado del panel sigue funcionando.
  }
}

export const remember = (link: SavedLink) => write([link, ...savedLinks().filter((l) => l.slug !== link.slug)]);
export const forget = (slug: string) => write(savedLinks().filter((l) => l.slug !== slug));
export const panelPath = ({ slug, key }: SavedLink) => `/panel/${slug}#k=${key}`;
