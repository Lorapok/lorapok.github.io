// Public routing only. Each product keeps its own dataset and private Worker bindings.
// Adding a product requires an explicit path review and separate consent integration.
export const PRODUCTS = Object.freeze({
  lorahost: Object.freeze({
    origin: 'https://lorahost.tech',
    datasetId: '1192690359953127',
    signingKeyBinding: 'PRODUCT_HMAC_LORAHOST',
    metaTokenBinding: 'META_CAPI_TOKEN_LORAHOST',
    paths: Object.freeze([
      '/', '/hosting', '/domains', '/support', '/about', '/docs',
      '/bn', '/bn/hosting', '/bn/domains', '/bn/support', '/bn/about', '/bn/docs',
    ]),
  }),
});
