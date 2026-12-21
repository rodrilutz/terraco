// Single source of truth shared by the local server, the Worker and the build.
export const mimeTypes = {html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml'};

export const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};

export function mimeTypeOf(filename) {
  const extension = filename.split('.').pop();
  return Object.hasOwn(mimeTypes, extension) ? mimeTypes[extension] : null;
}
