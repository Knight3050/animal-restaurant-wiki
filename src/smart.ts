import { ingredientText, materials, title, type Entry, type Player } from './model.ts'
import { analyze, describe, route, type recommend } from './engine.ts'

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
    default: return 0
  }
}

export function flowerPlan(entries: Entry[], inventory: Player['resources']['flowers']) {
  const groups = new Map<string, { flowers: string; entries: Entry[]; status: string; rank: number }>()
  for (const entry of entries) {
    const items = entry.conditions?.flatMap(c => c.type === 'flowers' ? c.items : [])
    if (!items?.length) continue
    const flowers = items.map(ingredientText).sort().join('、')
    const group = groups.get(flowers)
    if (group) {
      group.entries.push(entry)
      continue
    }
    const types = new Set(items.map(x => x.material))
    const missing = [...types].filter(id => inventory && !inventory.includes(id))
    const check = items.some(x => x.level !== undefined) || types.size < items.length
    const status = !inventory ? '库存未核对' : missing.length ? '缺少' + missing.map(id => materials[id][0]).join('、')
      : check ? '需核对数量或等级' : '花种齐全'
    groups.set(flowers, { flowers, entries: [entry], status, rank: missing.length ? 2 : !inventory || check ? 1 : 0 })
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank || b.entries.length - a.entries.length)
}

export function flowerReadiness(entry: Entry, index: ReadonlyMap<string, Entry>, player: Player) {
  const { checks, level } = analyze(entry, player)
  const remaining = new Set<string>()
  if (level === 'unavailable') remaining.add('当前不可招揽')
  for (const { condition, result } of checks) {
    if (result === 'met' || condition.type === 'flowers') continue
    if (condition.type === 'entry') {
      const target = index.get(condition.id)
      const name = target ? title(target) : '前置项目'
      remaining.add((result === 'unknown' || !target ? '待核对' : '还需') + name)
    } else remaining.add(describe(condition, undefined, player))
  }
  if (entry.partial || !entry.conditions) remaining.add('条件待补')
  const ready = !remaining.size && level === 'ready' && checks.some(x => x.condition.type === 'flowers')
  return { ready, notes: [...remaining] }
}

export function preparation(entry: Entry, index: ReadonlyMap<string, Entry>, player: Player) {
  const steps = route(entry, index, player).slice(0, -1)
  const analysis = analyze(entry, player)
  const requirements = analysis.checks.filter(({ condition, result }) =>
    result !== 'met' && condition.type !== 'entry' &&
    (condition.type !== 'manual' || entry.conditions?.includes(condition)))
  return { steps, requirements }
}

// Follow each guest's remaining route independently so shared purchases keep all beneficiaries.
export function guestBudget(guests: Entry[], index: ReadonlyMap<string, Entry>, player: Player) {
  const needs = new Map<string, { entry: Entry; guests: Entry[] }>()
  const selected = new Set<string>()
  let stars = 0
  const sources = new Map<string, Entry>()
  function checkStars(entry: Entry) {
    for (const rule of entry.conditions ?? []) {
      if (rule.type !== 'stars' || rule.min < stars || !rule.min) continue
      if (rule.min > stars) sources.clear()
      stars = rule.min
      sources.set(entry.id, entry)
    }
  }
  let incomplete = 0
  for (const guest of guests) {
    if (guest.kind !== 'guest' || selected.has(guest.id) || player.records[guest.id]?.status === 'owned') continue
    selected.add(guest.id)
    checkStars(guest)
    if (guest.partial || guest.conditions === undefined) incomplete++
    for (const entry of route(guest, index, player).slice(0, -1)) {
      const item = needs.get(entry.id) ?? { entry, guests: [] }
      item.guests.push(guest)
      needs.set(entry.id, item)
    }
  }
  const items = [...needs.values()]
  let cod = 0
  let sharedCod = 0
  let purchases = 0
  for (const { entry, guests } of items) {
    checkStars(entry)
    if (entry.price?.currency !== '鱼干') continue
    purchases++
    cod += entry.price.amount
    sharedCod += entry.price.amount * (guests.length - 1)
  }
  const held = player.resources.cod
  const starGap = player.resources.stars == null ? null : Math.max(0, stars - player.resources.stars)
  return { items, cod, purchases, sharedCod, incomplete, stars, starGap, starSources: [...sources.values()],
    gap: held == null || !purchases ? null : Math.max(0, cod - held) }
}

// Compare each candidate with the same selection. Only count new, priced dependencies.
export function sharedGuestOptions(available: Entry[], selected: Entry[], index: ReadonlyMap<string, Entry>, player: Player) {
  const base = guestBudget(selected, index, player)
  const planned = new Set(base.items.map(x => x.entry.id))
  const chosen = new Set(selected.map(x => x.id))
  const held = player.resources.cod
  if (!planned.size) return []
  return available.flatMap(guest => {
    if (guest.kind !== 'guest' || chosen.has(guest.id) || player.records[guest.id]?.status === 'owned'
      || analyze(guest, player).level === 'unavailable') return []
    const needs = route(guest, index, player).slice(0, -1)
    const shared = needs.filter(x => planned.has(x.id))
    if (!shared.length || needs.some(x => analyze(x, player).level === 'unavailable')) return []
    const extra = needs.filter(x => !planned.has(x.id))
    const purchases = extra.filter(x => x.price?.currency === '鱼干')
    const cod = purchases.reduce((sum, x) => sum + x.price!.amount, 0)
    const uncertain = purchases.length === 0 && (extra.length > 0 || !!guest.partial)
    const gap = held == null || uncertain ? null : Math.max(0, base.cod + cod - held)
    const requirements = preparation(guest, index, player).requirements
    return [{ guest, shared, extra, cod, uncertain, gap, requirements }]
  }).sort((a, b) => Number(a.uncertain) - Number(b.uncertain) || a.cod - b.cod
    || a.requirements.length - b.requirements.length || b.shared.length - a.shared.length)
}

export function sharedGuestGroups(options: ReturnType<typeof sharedGuestOptions>) {
  const groups = new Map<string, typeof options>()
  for (const option of options) {
    if (option.uncertain || !option.extra.length ||
      option.extra.some(entry => entry.price?.currency !== '鱼干')) continue
    const key = JSON.stringify(option.extra.map(entry => entry.id).sort())
    const members = groups.get(key) ?? []
    members.push(option)
    groups.set(key, members)
  }
  return [...groups.values()].filter(members => members.length > 1)
}

export function guestPlan(entries: Entry[], player: Player, goalsOnly = false, channel = '') {
  const index = new Map(entries.map(x => [x.id, x]))
  const needs = new Map<string, { entry: Entry; guests: Entry[]; goals: number; last: Entry[] }>()
  const guests = entries.filter(x => x.kind === 'guest' && (!channel || x.channels?.includes(channel))
    && player.records[x.id]?.status !== 'owned' && (!goalsOnly || player.records[x.id]?.goal))
  let covered = 0
  let incomplete = 0
  for (const guest of guests) {
    const { checks, level } = analyze(guest, player)
    if (checks.length || level === 'ready') covered++
    if (guest.partial || guest.conditions === undefined) incomplete++
    if (level === 'unavailable') continue
    for (const { condition, result } of checks) {
      if (condition.type !== 'entry' || result !== 'missing') continue
      const entry = index.get(condition.id)
      if (!entry || analyze(entry, player).level === 'unavailable') continue
      const item = needs.get(entry.id) ?? { entry, guests: [], goals: 0, last: [] }
      if (item.guests.includes(guest)) continue
      item.guests.push(guest)
      // A partial rule set can only establish the last known requirement.
      if (checks.every(c => c.result === 'met' ||
        (c.condition.type === 'entry' && c.condition.id === entry.id))) item.last.push(guest)
      if (player.records[guest.id]?.goal) item.goals++
      needs.set(entry.id, item)
    }
  }
  const items = [...needs.values()].sort((a, b) => b.goals - a.goals || b.guests.length - a.guests.length)
  return { items, covered, incomplete, total: guests.length }
}

/** Only reviewed direct prerequisites qualify. A saved personal decision always wins. */
export function inferredCollection(entries: Entry[], player: Player) {
  const index = new Map(entries.map(entry => [entry.id, entry]))
  const candidates = new Map<string, { entry: Entry; guests: Entry[] }>()
  for (const guest of entries) {
    if (guest.kind !== 'guest' || player.records[guest.id]?.status !== 'owned') continue
    for (const id of new Set(guest.inferenceIds)) {
      if (player.records[id] || !guest.conditions?.some(c => c.type === 'entry' && c.id === id)) continue
      const entry = index.get(id)
      if (!entry || !['recipe', 'facility', 'letter'].includes(entry.kind)) continue
      const item = candidates.get(id) ?? { entry, guests: [] }
      item.guests.push(guest)
      candidates.set(id, item)
    }
  }
  return [...candidates.values()].sort((a, b) => b.guests.length - a.guests.length)
}

export function reviewPriorities(entries: Entry[], player: Player) {
  const needs = new Map(guestPlan(entries, player).items.map(item => [item.entry.id, item]))
  return inferredCollection(entries, player).map(row => ({
    ...row, neededBy: needs.get(row.entry.id)?.guests ?? [], goals: needs.get(row.entry.id)?.goals ?? 0,
  })).sort((a, b) => b.goals - a.goals || b.neededBy.length - a.neededBy.length || b.guests.length - a.guests.length)
}

// Count once per collection change instead of scanning the catalog on every comparison.
export function seriesScores(entries: Entry[], player: Player) {
  const counts = new Map<string, { total: number; owned: number }>()
  for (const entry of entries) {
    if (entry.kind !== 'facility' || !entry.series) continue
    const count = counts.get(entry.series) ?? { total: 0, owned: 0 }
    count.total++
    if (player.records[entry.id]?.status === 'owned') count.owned++
    counts.set(entry.series, count)
  }
  return new Map([...counts].map(([key, { owned, total }]) => [key, (owned + 1) / total]))
}
