import type { Entry, Player } from './model.ts'
import { chineseTitle } from './model.ts'
import { analyze, type recommend } from './engine.ts'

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

export function guestPlan(entries: Entry[], player: Player, goalsOnly = false) {
  const index = new Map(entries.map(x => [x.id, x]))
  const needs = new Map<string, { entry: Entry; guests: Entry[]; goals: number }>()
  const guests = entries.filter(x => x.kind === 'guest' && chineseTitle(x)
    && player.records[x.id]?.status !== 'owned' && (!goalsOnly || player.records[x.id]?.goal))
  let covered = 0
  for (const guest of guests) {
    const { checks, level } = analyze(guest, player)
    if (checks.length || level === 'ready') covered++
    if (level === 'unavailable') continue
    for (const { condition, result } of checks) {
      if (condition.type !== 'entry' || result === 'met') continue
      const entry = index.get(condition.id)
      if (!entry || !chineseTitle(entry) || analyze(entry, player).level === 'unavailable') continue
      const item = needs.get(entry.id) ?? { entry, guests: [], goals: 0 }
      if (item.guests.includes(guest)) continue
      item.guests.push(guest)
      if (player.records[guest.id]?.goal) item.goals++
      needs.set(entry.id, item)
    }
  }
  const items = [...needs.values()].sort((a, b) => b.goals - a.goals || b.guests.length - a.guests.length)
  return { items, covered, total: guests.length }
}
