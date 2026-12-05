import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { reviewOwnedList } from '../src/collection.ts'
import type { Entry } from '../src/model.ts'

const [inputPath, outputPath] = process.argv.slice(2)
if (!inputPath) {
  console.error('Usage: node scripts/audit-collection.ts <private-collection.json> [private-report.json]')
  process.exitCode = 1
} else {
  try {
    const input: unknown = JSON.parse(readFileSync(inputPath, 'utf8').replace(/^\uFEFF/, ''))
    const catalog: Entry[] = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'))
    const { preview, rows } = reviewOwnedList(input, catalog)
    const totals = {
      input: rows.length, matched: rows.filter(row => row.status === 'matched').length,
      ambiguous: rows.filter(row => row.status === 'ambiguous').length,
      unmatched: rows.filter(row => row.status === 'unmatched').length,
      uniqueCatalogIds: Object.keys(preview.records).length, duplicates: preview.duplicates,
    }
    console.log(JSON.stringify(totals, null, 2))
    if (outputPath) {
      const reportPath = resolve(outputPath)
      mkdirSync(dirname(reportPath), { recursive: true })
      writeFileSync(reportPath, JSON.stringify({ totals, rows }, null, 2), { encoding: 'utf8', flag: 'wx' })
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
