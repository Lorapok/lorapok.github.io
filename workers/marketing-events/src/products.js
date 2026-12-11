// Public routing only. Each product keeps its own dataset and private Worker bindings.
// Adding a product requires an explicit path review and separate consent integration.
export const PRODUCTS = Object.freeze({
  lorahost: Object.freeze({
    origin: 'https://lorahost.tech',
    datasetId: '1192690359953127',
    signingKeyBinding: 'PRODUCT_HMAC_LORAHOST',
    metaTokenBinding: 'META_CAPI_TOKEN_LORAHOST',
    paths: Object.freeze([
      '/', '/about', '/bn', '/bn/domains', '/bn/email', '/bn/guides',
      '/bn/guides/billing-support', '/bn/guides/choosing-hosting',
      '/bn/guides/domain-registration-renewal', '/bn/guides/wordpress-launch',
      '/bn/helping-hand', '/bn/hosting', '/bn/onboard', '/bn/security',
      '/bn/support', '/bn/workspace', '/docs', '/domains', '/email',
      '/guides', '/guides/billing-support', '/guides/choosing-hosting',
      '/guides/domain-registration-renewal', '/guides/wordpress-launch',
      '/helping-hand', '/hosting', '/legal/aup', '/legal/delivery',
      '/legal/domains', '/legal/privacy', '/legal/refund', '/legal/terms',
      '/onboard', '/security', '/support', '/workspace',
    ]),
  }),
});
