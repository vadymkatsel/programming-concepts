const RAW_ALLOWED_DOMAIN = (import.meta.env.VITE_ALLOWED_DOMAIN as string | undefined)
  ?.trim()
  .replace(/^@+/, '')
  .toLowerCase();

export const ALLOWED_DOMAIN = RAW_ALLOWED_DOMAIN || 'kse.org.ua';
export const ALLOWED_DOMAIN_AT = `@${ALLOWED_DOMAIN}`;
