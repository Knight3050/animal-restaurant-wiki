import { groups, kinds, materials, seasons, statuses } from './model.ts'
import type { Entry, Kind, Player, RecordEntry, Resources, Status } from './model.ts'

export const storageKey = 'animal-restaurant-collection:v1'
export const idPattern = /^[a-z][a-z0-9-]*:[a-z0-9][a-z0-9-]*$/
export const emptyResources = (): Resources => ({
  stars: null, promotion: null, season: null, time: '', fish: null, flowers: null, events: null, cod: null, likes: null, bells: null, diamonds: null,
})
export const blank = (): Player => ({ schema: 1, guestMappingRevision: 2, records: {}, resources: emptyResources() })
const owns = (object: object, key: string) => Object.hasOwn(object, key)
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value))

export function record(player: Player, ids: string[], status?: Status, goal?: boolean) {
  const now = new Date().toISOString()
  for (const id of new Set(ids)) {
    if (!idPattern.test(id)) continue
    const old = player.records[id]
    const next = status ?? old?.status ?? 'missing'
    const target = goal ?? old?.goal ?? false
    if (next === old?.status && target === old.goal) continue
    player.records[id] = {
      status: next, goal: target, changedAt: now,
      ...(next === 'owned' && { obtainedAt: old?.obtainedAt ?? now }),
    }
  }
}

export interface ImportPreview {
  records: Record<string, RecordEntry>
  resources?: Resources
  unmatched: string[]
  unknownIds: string[]
  duplicates: number
  full: boolean
  statusOnly?: boolean
}
const newPreview = (full = false): ImportPreview => ({ records: {}, unmatched: [], unknownIds: [], duplicates: 0, full })

export function parseResources(value: unknown): Resources {
  if (!isObject(value)) throw new Error('资源设置格式不正确。')
  const parsed = emptyResources()
  for (const field of ['stars', 'promotion', 'cod', 'likes', 'bells', 'diamonds'] as const) {
    const n = value[field]
    if (n == null) continue
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw new Error('资源数量必须为非负整数。')
    parsed[field] = n
  }
  for (const field of ['fish', 'flowers', 'events'] as const) {
    const list: unknown = value[field]
    if (list == null) continue
    if (!Array.isArray(list) || !list.every(x => typeof x === 'string' && x.length && (field !== 'flowers' || owns(materials, x)))) {
      throw new Error('资源列表包含不支持的值。')
    }
    Object.assign(parsed, { [field]: [...new Set(list)] })
  }
  if (value.season != null) {
    if (!seasons.some(season => season === value.season)) throw new Error('季节格式不正确。')
    parsed.season = value.season as Resources['season']
  }
  if (value.time != null) {
    if (typeof value.time !== 'string' || (value.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time))) throw new Error('时间格式不正确。')
    parsed.time = value.time
  }
  return parsed
}

export function previewJson(text: string, index: ReadonlyMap<string, Entry>): ImportPreview {
  return previewCollection(parseCollectionJson(text), index)
}

const parseCollectionJson = (text: string): unknown => JSON.parse(text.replace(/^\uFEFF/, ''))

// Older exports used local IDs before these facilities were matched to the Wiki.
const facilityIds = new Map([
  ['facility:cn-sweet-love', 'facility:sweet-love'],
  ['facility:cn-dream-table', 'facility:reverie-table'],
  ['facility:cn-dream-coffee', 'facility:reverie-coffee-bar'],
  ['facility:cn-dream-fence', 'facility:reverie-fence'],
])

function previewCollection(value: unknown, index: ReadonlyMap<string, Entry>): ImportPreview {
  if (isObject(value) && value.format === 'animal-restaurant-personal-collection-by-name') {
    return reviewOwnedList(value, [...index.values()]).preview
  }
  if (!isObject(value) || value.schema !== 1 || !isObject(value.records)) throw new Error('请选择本站备份或支持的个人名称清单。')
  const result = newPreview(true)
  // The old screenshot slot labelled 绵羊 used Sheepie's ID. Never merge two explicit records.
  const oldSheep = value.guestMappingRevision === undefined && !owns(value.records, 'guest:sheep')
    && index.get('guest:sheep')?.zhHans === '绵羊' && index.get('guest:sheepie')?.zhHans === '咩咩'
  for (const [id, item] of Object.entries(value.records)) {
    if (!idPattern.test(id) || !isObject(item) || typeof item.status !== 'string' || !owns(statuses, item.status)
      || typeof item.goal !== 'boolean' || !isDate(item.changedAt)
      || (item.obtainedAt !== undefined && (item.status !== 'owned' || !isDate(item.obtainedAt)))) {
      throw new Error(`收集记录格式不正确：${id}`)
    }
    const alias = oldSheep && id === 'guest:sheepie' ? 'guest:sheep' : facilityIds.get(id)
    const key = alias && index.has(alias) ? alias : id
    const previous = result.records[key]
    if (previous) {
      result.duplicates++
      const delta = Date.parse(previous.changedAt) - Date.parse(item.changedAt)
      if (delta > 0 || (delta === 0 && key !== id)) continue
    }
    result.records[key] = { status: item.status as Status, goal: item.goal, changedAt: item.changedAt,
      ...(typeof item.obtainedAt === 'string' && { obtainedAt: item.obtainedAt }) }
    if (!index.has(key)) result.unknownIds.push(key)
  }
  if (value.resources !== undefined) result.resources = parseResources(value.resources)
  return result
}

export function loadLocalCollection(
  stored: string | null,
  index: ReadonlyMap<string, Entry>,
  defaults: { revision: number; ownedIds: readonly string[] },
) {
  const snapshot = stored ? parseCollectionJson(stored) : undefined
  const backup = stored ? previewCollection(snapshot, index) : undefined
  const player = blank()
  player.records = backup?.records ?? player.records
  player.resources = backup?.resources ?? player.resources

  if (isObject(snapshot) && snapshot.defaultCollectionRevision === defaults.revision) {
    return { player, initializedDefaults: false }
  }

  const changedAt = new Date().toISOString()
  for (const id of defaults.ownedIds) {
    if (index.has(id) && !owns(player.records, id)) player.records[id] = { status: 'owned', goal: false, changedAt }
  }
  return { player, initializedDefaults: true }
}

export const normalize = (text: string) =>
  text.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()

function entryNames(entry: Entry): string[] {
  return [entry.en, entry.zh, entry.zhHans, entry.zhHant, ...(entry.wikiAliases ?? []), ...(entry.aliases ?? [])].filter((value): value is string => Boolean(value))
}

function nameIndex(entries: readonly Entry[]) {
  const index = new Map<string, Entry[]>()
  for (const entry of entries) {
    for (const label of new Set(entryNames(entry).map(normalize))) {
      const matches = index.get(label) ?? []
      matches.push(entry)
      index.set(label, matches)
    }
  }
  return index
}

function addOwnedRecord(preview: ImportPreview, id: string, now: string) {
  if (preview.records[id]) preview.duplicates++
  preview.records[id] = { status: 'owned', goal: false, changedAt: now, obtainedAt: now }
}

export function previewText(text: string, entries: Entry[]): ImportPreview {
  const result = newPreview()
  result.statusOnly = true
  const index = nameIndex(entries)
  const categories = new Map<string, readonly Kind[]>([
    ...Object.entries(kinds).map(([kind, label]): [string, Kind[]] => [label, [kind as Kind]]),
    ...groups.map((group): [string, Kind[]] => [group.name, group.kinds]),
    ['客人', groups[0].kinds], ['家具', ['facility']], ['前院演出嘉宾', ['performer']],
  ])
  const now = new Date().toISOString()
  for (const line of text.split(/\r?\n/)) {
    const prefix = line.match(/^\s*([^:：]+?)(?:新增|已获得|已购买)?\s*[:：]\s*/)
    const category = prefix ? categories.get(prefix[1].trim()) : undefined
    const names = (category && prefix ? line.slice(prefix[0].length) : line).split(/[、,，;；\t]+/).map(s => s.trim()).filter(Boolean)
    for (const name of names) {
      const matches = (index.get(normalize(name)) ?? []).filter(entry => !category || category.includes(entry.kind))
      if (matches.length !== 1) {
        result.unmatched.push(matches.length ? `${name}（重名）` : name)
        continue
      }
      addOwnedRecord(result, matches[0].id, now)
    }
  }
  return result
}

const ownedCategories: Record<string, Record<string, Kind>> = {
  customers: { ordinary: 'guest', special: 'special', boothOwners: 'booth', performers: 'performer' },
  mementos: { ordinary: 'memento', costumes: 'costume', posters: 'poster' },
  letters: { independent: 'letter', series: 'letter', priceIncreasePermits: 'letter', uncategorized: 'letter' },
  recipes: { purchased: 'recipe' },
}

export interface NameReviewRow {
  kind: Kind
  name: string
  status: 'matched' | 'ambiguous' | 'unmatched'
  candidates: string[]
}

export function reviewOwnedList(input: unknown, entries: readonly Entry[]) {
  if (!isObject(input) || input.format !== 'animal-restaurant-personal-collection-by-name'
    || input.schemaVersion !== 1 || input.scope !== 'personal-owned-only' || !isObject(input.collection)) {
    throw new Error('个人名称清单格式不正确。')
  }
  const preview = newPreview()
  preview.statusOnly = true
  const rows: NameReviewRow[] = []
  const index = nameIndex(entries)
  const now = new Date().toISOString()
  for (const [group, categories] of Object.entries(input.collection)) {
    if (!owns(ownedCategories, group) || !isObject(categories)) throw new Error('个人名称清单包含未知分类。')
    for (const [category, names] of Object.entries(categories)) {
      if (!owns(ownedCategories[group], category) || !Array.isArray(names)
        || !names.every(name => typeof name === 'string' && name.trim())) throw new Error('个人名称清单包含无效条目。')
      const kind = ownedCategories[group][category]
      for (const value of names) {
        const name = value.trim()
        const candidates = (index.get(normalize(name)) ?? []).filter(entry => entry.kind === kind).map(entry => entry.id)
        const status = candidates.length === 1 ? 'matched' : candidates.length ? 'ambiguous' : 'unmatched'
        rows.push({ name, kind, status, candidates })
        if (status === 'matched') addOwnedRecord(preview, candidates[0], now)
        else preview.unmatched.push(status === 'ambiguous' ? `${name}（重名）` : name)
      }
    }
  }
  return { preview, rows }
}

export function applyImport(player: Player, preview: ImportPreview, mode: 'replace' | 'merge'): Player {
  if (mode === 'replace' && (!preview.full || preview.unmatched.length)) throw new Error('覆盖需要一份可完整识别的备份。')
  const records = mode === 'replace' ? {} : { ...player.records }
  for (const [id, incoming] of Object.entries(preview.records)) {
    const current = records[id]
    if (preview.statusOnly && current) {
      if (current.status !== 'owned') records[id] = { ...incoming, goal: current.goal }
    } else if (!current || Date.parse(incoming.changedAt) >= Date.parse(current.changedAt)) {
      records[id] = incoming
    }
  }
  return { schema: 1, guestMappingRevision: 2, records, resources: preview.resources ?? player.resources }
}

export function matches(entry: Entry, query: string) {
  const needle = normalize(query)
  return entryNames(entry).some(name => normalize(name).includes(needle))
}
