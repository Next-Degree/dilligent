import { logoDevUrl } from '@trycompai/integration-platform';

/** Hostname of a vendor website, or null when there is nothing usable to derive one from. */
export function vendorDomain(website: string | null | undefined): string | null {
  if (!website) return null;
  const domain = website
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
  return domain || null;
}

/**
 * Logo for a vendor: whatever was stored, else one derived from the vendor's domain.
 * Returns null when neither is available, so callers render their own placeholder rather
 * than a broken image.
 */
export function vendorLogoUrl({
  logoUrl,
  website,
}: {
  logoUrl: string | null | undefined;
  website: string | null | undefined;
}): string | null {
  if (logoUrl) return logoUrl;

  const domain = vendorDomain(website);
  if (!domain) return null;

  // The token comes from LOGO_DEV_TOKEN; logoDevUrl omits it when unset.
  return logoDevUrl({ domain, size: 64 });
}
