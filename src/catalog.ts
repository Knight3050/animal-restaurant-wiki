import type { Entry, Player } from './model.ts'

export type CatalogLanguage = 'localized' | 'english' | 'all'

export function catalogItems(entries: readonly Entry[], language: CatalogLanguage) {
  const hasChineseName = (entry: Entry) => Boolean(entry.zh?.trim())
  if (language === 'localized') return entries.filter(hasChineseName)
  if (language === 'english') return entries.filter(entry => !hasChineseName(entry))
  return [...entries.filter(hasChineseName), ...entries.filter(entry => !hasChineseName(entry))]
}

export function catalogProgress(entries: readonly Entry[], player: Player) {
  const owned = entries.filter(entry => player.records[entry.id]?.status === 'owned').length
  const total = entries.length
  const percent = total ? Math.floor(1000 * owned / total) / 10 : 0
  return { owned, total, remaining: total - owned, percent }
}
