import { createContext, useContext } from 'react'
import type { DetailKey } from './detailKeys'

/** Opens the details drawer; the overview page provides it, blocks call it. */
export const OpenDetailContext = createContext<(key: DetailKey) => void>(() => {})
export const useOpenDetail = () => useContext(OpenDetailContext)
