import type { RouteObject } from 'react-router-dom'
import { KitFramePage } from './KitFramePage'
import { KitPreviewPage } from './KitPreviewPage'

/** The preview and its device frame exist in development only; both are public and need no backend. */
export function kitRoutes(dev: boolean): RouteObject[] {
  if (!dev) return []
  return [
    { path: '/kit-preview', element: <KitPreviewPage /> },
    { path: '/kit-frame', element: <KitFramePage /> },
  ]
}
