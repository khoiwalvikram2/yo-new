import { createContext } from 'react'

/** True inside a StatStrip: its stats are the strip's segments (no icon tile; the strip's label and sub line). */
export const InStatStrip = createContext(false)
