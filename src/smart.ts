import type { Entry, Player } from './model.ts'
import type { recommend } from './engine.ts'

export function priorityScore(item: ReturnType<typeof recommend>[number], goal: string, index: ReadonlyMap<string, Entry>, player: Player) {
  const entry = item.entry
  const targets = new Set([...item.after.map(x => x.entry.id), ...(entry.unlocks ?? [])])
  const related = [...targets].flatMap(id => {
    const target = index.get(id)
    return target && player.records[id]?.status !== 'owned' ? [target] : []
  })
  switch (goal) {
    case 'wishes': return entry.benefits?.wishes ?? related.filter(x => x.facilityType === '许愿池').length
    case 'cod': return entry.benefits?.cod ?? 0
    case 'feature': return Number(Boolean(entry.benefits?.feature))
    case 'limited': return Number(Boolean(entry.limited))
    case 'recipe': return related.filter(x => x.kind === 'recipe').length
    case 'guest': return related.filter(x => x.kind === 'guest' || x.kind === 'special').length
    case 'letters': return (entry.recipes?.length ?? 0) + related.filter(x => x.kind === 'letter').length
    case 'series': {
      if (!entry.series) return 0
      const set = [...index.values()].filter(x => x.kind === 'facility' && x.series === entry.series)
      return (set.filter(x => player.records[x.id]?.status === 'owned').length + 1) / set.length
    }
    default: return 0
  }
}
