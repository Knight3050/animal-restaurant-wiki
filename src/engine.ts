import { hasChineseText, ingredientText } from './model.ts'
import type { Combination, Condition, Entry, Kind, Player } from './model.ts'

export type Level = 'ready' | 'one' | 'multiple' | 'unavailable' | 'unknown'
type Result = 'met' | 'missing' | 'unavailable' | 'unknown'
export const levels: Record<Level, string> = {
  ready: '当前可解锁', one: '差一项条件', multiple: '缺多项条件', unavailable: '暂不可解锁', unknown: '条件待核实',
}
export function describe(condition: Condition, name: (id: string) => string = id => id, player?: Player) {
  switch (condition.type) {
    case 'entry': return name(condition.id)
    case 'stars':
    case 'likes': {
      const min = condition.min.toLocaleString()
      const label = condition.type === 'stars' ? `${min} 星` : `外卖好评 ≥ ${min}`
      if (!player) return label
      const held = player.resources[condition.type]
      if (held == null) return label + '（未填写）'
      return held < condition.min ? label + `（还差 ${(condition.min - held).toLocaleString()}）` : label
    }
    case 'promotion': return `宣传等级 ≥ ${condition.min}`
    case 'fish': return condition.any.map(item => hasChineseText(item) ? item : '鱼类待核对').join(' / ')
    case 'flowers': return condition.items.map(ingredientText).join('、')
    case 'season': return condition.any.join(' / ') + '季'
    case 'time': return `${condition.start}–${condition.end}`
    case 'event': return hasChineseText(condition.id) ? condition.id : '活动名称待核对'
    case 'manual': return hasChineseText(condition.label) ? condition.label : '条件待核对'
  }
}
function check(condition: Condition, player: Player, acquired?: string): Result {
  const r = player.resources
  switch (condition.type) {
    case 'entry':
      if (condition.id === acquired || player.records[condition.id]?.status === 'owned') return 'met'
      return player.records[condition.id]?.status === 'checking' ? 'unknown' : 'missing'
    case 'likes':
    case 'stars':
    case 'promotion': return r[condition.type] == null ? 'unknown' : r[condition.type]! >= condition.min ? 'met' : 'missing'
    case 'flowers': {
      if (r.flowers === null) return 'unknown'
      if (!condition.items.every(x => r.flowers!.includes(x.material))) return 'missing'
      return condition.items.some(x => x.level !== undefined) ? 'unknown' : 'met'
    }
    case 'fish': return r.fish === null ? 'unknown' : condition.any.some(x => r.fish!.includes(x)) ? 'met' : 'missing'
    case 'season': return r.season === null ? 'unknown' : condition.any.includes(r.season) ? 'met' : 'unavailable'
    case 'time': {
      if (!r.time) return 'unknown'
      const { start, end } = condition
      const within = start < end ? r.time >= start && r.time < end : r.time >= start || r.time < end
      return within ? 'met' : 'unavailable'
    }
    case 'event': return r.events === null ? 'unknown' : r.events.includes(condition.id) ? 'met' : 'unavailable'
    case 'manual': return 'unknown'
  }
}
// Buying is only one possible route. Keep store costs out of general unlock checks.
export function storeProgress(entry: Entry, player: Player) {
  if (entry.kind !== 'costume' || !entry.channels?.includes('招牌商店') || !entry.price) return
  const { amount, currency } = entry.price
  if (currency !== '铃铛' && currency !== '钻石') return
  const gaps: string[] = []
  const unknown: string[] = []
  function compare(label: string, needed: number, held: number | null) {
    if (!needed) return
    if (held == null) unknown.push(label + '未填写')
    else if (held < needed) gaps.push(label + '还差 ' + (needed - held).toLocaleString())
  }
  const likes = entry.details?.['好评要求']
  if (typeof likes === 'number') compare('好评', likes, player.resources.likes)
  compare(currency, amount, currency === '铃铛' ? player.resources.bells : player.resources.diamonds)
  return {
    rank: gaps.length ? 2 : unknown.length ? 1 : 0,
    text: [...gaps, ...unknown].join(' · ') || '已满足已知购买要求',
  }
}

export function analyze(entry: Entry, player: Player, acquired?: string) {
  const checks: { condition: Condition; result: Result }[] = (entry.conditions ?? []).map(condition => ({ condition, result: check(condition, player, acquired) }))
  if (storeProgress(entry, player)) {
    const manual = checks.findIndex(x => x.condition.type === 'manual' && x.condition.label === '满足招牌商店好评要求')
    if (manual >= 0) checks.splice(manual, 1)
  }
  if (entry.recipes?.length) {
    const inventory = player.resources.flowers
    const feasible = entry.recipes.filter(combination => combination.every(item => !item || inventory?.includes(item.material)))
    const levelFree = feasible.some(combination => combination.every(item => item?.level === undefined))
    checks.push({
      condition: { type: 'manual', label: feasible.length && !levelFree ? '海德薇花朵等级待核对' : '海德薇配方材料' },
      result: levelFree ? 'met' : feasible.length || inventory === null ? 'unknown' : 'missing',
    })
  }
  if (entry.price?.currency === '鱼干' && entry.price.amount) {
    checks.push({
      condition: { type: 'manual', label: `持有 ${entry.price.amount.toLocaleString()} 鱼干` },
      result: player.resources.cod === null ? 'unknown' : player.resources.cod >= entry.price.amount ? 'met' : 'missing',
    })
  }
  const missing = checks.filter(x => x.result === 'missing').length
  const level: Level = entry.retired || checks.some(x => x.result === 'unavailable') ? 'unavailable'
    : entry.conditions === undefined || entry.partial || checks.some(x => x.result === 'unknown') ? 'unknown'
    : missing === 0 ? 'ready' : missing === 1 ? 'one' : 'multiple'
  return { level, missing, checks }
}

export function route(entry: Entry, index: ReadonlyMap<string, Entry>, player?: Player) {
  const seen = new Set<string>()
  const steps: Entry[] = []
  function visit(item: Entry) {
    if (seen.has(item.id)) return
    seen.add(item.id)
    for (const condition of item.conditions ?? []) {
      if (condition.type !== 'entry') continue
      const next = index.get(condition.id)
      // Once a prerequisite is owned, its own purchase history is irrelevant.
      if (next && player?.records[next.id]?.status !== 'owned') visit(next)
    }
    steps.push(item)
  }
  visit(entry)
  return steps
}

const ranks: Record<Level, number> = { ready: 0, one: 1, multiple: 2, unknown: 3, unavailable: 4 }
export function recommend(entries: Entry[], player: Player, kind?: Kind, allowCombination?: (combination: Combination) => boolean) {
  const downstream = new Map<string, Entry[]>()
  for (const entry of entries) {
    if (player.records[entry.id]?.status === 'owned') continue
    const prerequisites = new Set(entry.conditions?.flatMap(x => x.type === 'entry' ? [x.id] : []))
    for (const id of prerequisites) {
      const list = downstream.get(id) ?? []
      list.push(entry)
      downstream.set(id, list)
    }
  }
  const candidates = entries.filter(entry => (!kind || entry.kind === kind) && player.records[entry.id]?.status !== 'owned')
  return candidates.flatMap(entry => {
    if (!allowCombination || entry.kind !== 'letter') return [entry]
    const recipes = entry.recipes?.filter(allowCombination)
    return recipes?.length ? [{ ...entry, recipes }] : []
  }).map(entry => {
    const after = (downstream.get(entry.id) ?? []).map(target => ({ entry: target, ...analyze(target, player, entry.id) }))
    return {
      entry, ...analyze(entry, player), after,
      direct: after.filter(x => x.level === 'ready').length,
      advances: after.filter(x => x.level !== 'ready').length,
    }
  }).sort((a, b) => ranks[a.level] - ranks[b.level] || b.direct - a.direct || b.advances - a.advances || a.missing - b.missing
    || (a.entry.price?.currency === b.entry.price?.currency && a.entry.price && b.entry.price ? a.entry.price.amount - b.entry.price.amount : 0))
}

export function groupCombinations(items: { entry: Entry; combinations: Combination[] }[]) {
  const groups = new Map<string, { combination: Combination; entries: Entry[] }>()
  for (const { entry, combinations } of items) {
    for (const combination of combinations) {
      const key = combination.map(x => x ? `${x.material}:${x.level ?? 0}` : '').sort().join('|')
      const group = groups.get(key) ?? { combination, entries: [] }
      if (!group.entries.some(x => x.id === entry.id)) group.entries.push(entry)
      groups.set(key, group)
    }
  }
  return [...groups.values()].sort((a, b) => b.entries.length - a.entries.length)
}
