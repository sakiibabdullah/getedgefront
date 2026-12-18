import { BRAND_NAME, SITE_URL } from "./brand";

/**
 * Per-page metadata (Phase 11 B7): one place for the title, description, canonical URL and the
 * Open Graph / Twitter tags, so every public page has all of them and they always agree.
 */
export function pageMeta(p: {
  title: string;
  description: string;
  path: string;
  /** false: the segment has its own opengraph-image file (station pages), which then applies */
  defaultImage?: boolean;
}) {
  const og =
    p.defaultImage === false
      ? {}
      : { images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: BRAND_NAME }] };
  const tw = p.defaultImage === false ? {} : { images: ["/opengraph-image.png"] };
  const url = `${SITE_URL}${p.path === "/" ? "/" : p.path}`;
  const full = p.path === "/" ? p.title : `${p.title} | ${BRAND_NAME}`;
  return {
    title: p.path === "/" ? { absolute: p.title } : p.title,
    description: p.description,
    alternates: { canonical: url },
    openGraph: {
      title: full,
      description: p.description,
      url,
      type: "website" as const,
      siteName: BRAND_NAME,
      // A page's own openGraph replaces the site-wide one, image included, so the default share
      // image is named here (an image named here would also hide a segment's own image file).
      ...og,
    },
    twitter: {
      card: "summary_large_image" as const,
      title: full,
      description: p.description,
      ...tw,
    },
  };
}
