import type { RouteObject } from 'react-router-dom'

/** The preview and its device frame exist in development only; both are public and need no backend.
 *  The pages load lazily, and the router only calls this behind `import.meta.env.DEV`, so a production
 *  build leaves their code out. */
export function kitRoutes(dev: boolean): RouteObject[] {
  if (!dev) return []
  return [
    { path: '/kit-preview', lazy: async () => ({ Component: (await import('./KitPreviewPage')).KitPreviewPage }) },
    { path: '/kit-frame', lazy: async () => ({ Component: (await import('./KitFramePage')).KitFramePage }) },
  ]
}
