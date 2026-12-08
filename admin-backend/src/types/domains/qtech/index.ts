import { readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

export const qtechTypes = readFileSync(join(__dirname, 'qtech.graphql'), 'utf-8')
