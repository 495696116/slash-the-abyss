declare const __PACKAGED_MODELS__: string[]
export const fullstack =
  document.querySelector('meta[name="zhanyuan-service"]')?.getAttribute('content') === 'fullstack'
export const packagedModels = __PACKAGED_MODELS__
