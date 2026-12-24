export interface SeoPayload {
  title: string;
  description: string;
  canonicalPath?: string;
  imageUrl?: string;
  ogType?: 'website' | 'book' | 'article';
  robots?: 'index, follow' | 'noindex, nofollow';
  jsonLd?: Record<string, unknown>;
}

export const DEFAULT_SEO: Required<Pick<SeoPayload, 'title' | 'description' | 'ogType' | 'robots'>> = {
  title: 'Koma — Mangás, Manhwas e Webtoons Online',
  description:
    'Descubra, acompanhe e leia mangás, manhwas, manhuas e webtoons de criadores independentes em alta qualidade na Koma.',
  ogType: 'website',
  robots: 'index, follow',
};

function upsertMeta(selector: string, attrName: 'name' | 'property', attrValue: string, content: string) {
  let el = document.head.querySelector(selector) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function upsertJsonLd(data?: Record<string, unknown>) {
  const id = 'koma-jsonld';
  const existing = document.getElementById(id);
  if (!data) {
    if (existing) existing.remove();
    return;
  }
  let script = existing as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = id;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function applyPageSeo(payload: SeoPayload) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const title = payload.title.trim() || DEFAULT_SEO.title;
  const description = (payload.description.trim() || DEFAULT_SEO.description).slice(0, 160);
  const ogType = payload.ogType || DEFAULT_SEO.ogType;
  const robots = payload.robots || DEFAULT_SEO.robots;
  const canonicalUrl = `${window.location.origin}${payload.canonicalPath || window.location.pathname}`;

  document.title = title;
  upsertMeta('meta[name="description"]', 'name', 'description', description);
  upsertMeta('meta[name="robots"]', 'name', 'robots', robots);
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', title);
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', description);
  upsertMeta('meta[property="og:type"]', 'property', 'og:type', ogType);
  upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
  upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', title);
  upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description);
  upsertCanonical(canonicalUrl);

  if (payload.imageUrl && isSafeHttpUrl(payload.imageUrl)) {
    const absImage = new URL(payload.imageUrl, window.location.origin).href;
    upsertMeta('meta[property="og:image"]', 'property', 'og:image', absImage);
    upsertMeta('meta[name="twitter:image"]', 'name', 'twitter:image', absImage);
  } else {
    document.head.querySelector('meta[property="og:image"]')?.remove();
    document.head.querySelector('meta[name="twitter:image"]')?.remove();
  }

  upsertJsonLd(payload.jsonLd);
}
