import { readFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

export const commonTypes = ['common.graphql', 'dashboardOverview.graphql']
  .map((file) => readFileSync(join(__dirname, file), 'utf-8'))
  .join('\n')
