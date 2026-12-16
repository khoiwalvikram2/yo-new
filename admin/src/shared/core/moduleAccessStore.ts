/**
 * The modules switched off for the signed-in user's whitelabel (owner 2026-12-10: an off module must not show
 * anywhere for the whitelabel's admins and downline). AppConfigProvider fills it from appDisplayConfig.features;
 * it stays empty for a Super Admin, who is never limited. Kept in the browser so a reload does not flash the
 * off modules before the query answers.
 */
import { useMemo } from 'react'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import {
  ADMIN_MODULES,
  productsOn,
  type AdminModule,
  type ProductModule,
} from './adminModules'

interface ModuleAccessState {
  modulesOff: AdminModule[]
  setModulesOff: (modules: readonly AdminModule[]) => void
}

function same(a: readonly AdminModule[], b: readonly AdminModule[]): boolean {
  return a.length === b.length && a.every((m, i) => m === b[i])
}

export const useModuleAccessStore = create<ModuleAccessState>()(
  persist(
    (set, get) => ({
      modulesOff: [],
      setModulesOff: (modules) => {
        const next = ADMIN_MODULES.filter((m) => modules.includes(m))
        if (!same(get().modulesOff, next)) set({ modulesOff: next })
      },
    }),
    {
      name: 'module-access',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ modulesOff: state.modulesOff }),
    },
  ),
)

/** The modules that are off right now (outside React: models, guards, pure helpers). */
export function modulesOffNow(): readonly AdminModule[] {
  return useModuleAccessStore.getState().modulesOff
}

/** Whether a module is on right now (outside React). */
export function isModuleOn(module: AdminModule): boolean {
  return !modulesOffNow().includes(module)
}

/** The modules that are off; re-renders when they change. */
export function useModulesOff(): readonly AdminModule[] {
  return useModuleAccessStore((s) => s.modulesOff)
}

/** Whether a module is on; re-renders when it changes. */
export function useModuleOn(module: AdminModule): boolean {
  return useModuleAccessStore((s) => !s.modulesOff.includes(module))
}

/** The betting products still on (sports, casino, matka order). */
export function useProductsOn(): ProductModule[] {
  const off = useModulesOff()
  return useMemo(() => productsOn(off), [off])
}

/** A list of product names (any case) without the products that are off. */
export function filterProductsOn<T extends string>(products: readonly T[], off: readonly AdminModule[] = modulesOffNow()): T[] {
  return products.filter((p) => !off.includes(String(p).toLowerCase() as AdminModule))
}
