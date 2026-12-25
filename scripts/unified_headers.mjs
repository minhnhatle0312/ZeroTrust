// Apply only to the Unified static app. Keycloak manages its own login and iframe policies.
export const unifiedHeaders=Object.freeze({
  'Content-Security-Policy':[
    "default-src 'self'", "script-src 'self'", "object-src 'none'", "base-uri 'none'",
    "frame-ancestors 'none'", "form-action 'self'", "frame-src 'self'", "connect-src 'self'",
    "img-src 'self' data: blob:", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  ].join('; '),
  'X-Frame-Options':'DENY',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Permissions-Policy':'camera=(self), geolocation=(self), microphone=(), display-capture=(), payment=(), usb=()',
});
