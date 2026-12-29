import type { Entry, Kind, Player } from './model.ts'
import { chineseTitle } from './model.ts'
import gameOrder from '../data/catalog-order.json' with { type: 'json' }

export type CatalogLanguage = 'localized' | 'english' | 'all'

export function catalogItems(entries: readonly Entry[], language: CatalogLanguage) {
  const hasChineseName = (entry: Entry) => Boolean(chineseTitle(entry)?.trim())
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

export const guestRowsPerPage = 8
const guestSlots = new Map(gameOrder.regularGuestPages.flat(2).map((id, i) => [id, i]))
export function guestPosition(entry: Entry) {
  if (entry.kind !== 'guest') return ''
  const i = guestSlots.get(entry.id)
  if (i === undefined) return '格位待核对'
  const row = Math.floor(i / 3)
  return `补录第 ${Math.floor(row / guestRowsPerPage) + 1} 页 · ${row % guestRowsPerPage + 1} 行 ${i % 3 + 1} 列`
}

export function guestGrid(entries: readonly Entry[]) {
  const byId = new Map(entries.map(x => [x.id, x]))
  const slots = gameOrder.regularGuestPages.flat(2).map(id => id ? byId.get(id) ?? null : null)
  return [...slots, ...entries.filter(x => !guestSlots.has(x.id))]
}
export const recordedSlots = gameOrder.regularGuestPages.flat(2).length

const customers = [...gameOrder.regularGuestPages.flat(2).filter(id => id !== null), ...gameOrder.groups.customers]
const gameOrderRanks = new Map(Object.entries({ ...gameOrder.groups, customers }).map(([group, ids]) => [
  group, new Map(ids.map((id, index) => [id, index])),
]))

export function orderByCatalog(entries: readonly Entry[], group: string) {
  const ranks = gameOrderRanks.get(group)
  if (!ranks) return entries
  const rank = (entry: Entry) => ranks.get(entry.id) ?? ranks.size
  return [...entries].sort((a, b) => rank(a) - rank(b))
}
type CatalogTab = { id: string; name: string; kind?: Kind; letterType?: Entry['letterType'] }

export const catalogTabs: Partial<Record<string, readonly CatalogTab[]>> = {
  customers: [
    { id: 'guest', name: '顾客', kind: 'guest' },
    { id: 'special', name: '特殊', kind: 'special' },
    { id: 'booth', name: '摊主', kind: 'booth' },
    { id: 'performer', name: '嘉宾', kind: 'performer' },
  ],
  mementos: [
    { id: 'memento', name: '纪念', kind: 'memento' },
    { id: 'costume', name: '装扮', kind: 'costume' },
    { id: 'poster', name: '海报', kind: 'poster' },
  ],
  letters: [
    { id: 'independent', name: '独立信件', letterType: '独立信件' },
    { id: 'series', name: '系列信件', letterType: '系列信件' },
    { id: 'unclassified', name: '分类待核对' },
  ],
}

export function catalogTab(group: string, tab: string) {
  const tabs = catalogTabs[group]
  return tabs?.find(item => item.id === tab) ?? tabs?.[0]
}

export function inCatalogTab(entry: Entry, tab: CatalogTab) {
  if (tab.id === 'unclassified') return entry.kind === 'letter' && !entry.letterType
  if (tab.kind) return entry.kind === tab.kind
  if (tab.letterType === '系列信件') return entry.letterType === '系列信件' || entry.letterType === '涨价许可'
  return entry.letterType === tab.letterType
}

export const letterSections = { staff: '员工', guests: '客人', other: '其他' } as const
export type LetterSection = keyof typeof letterSections

const letterFamilies: Record<string, { section: LetterSection; name: string }> = {
  "Eggy the Handyman's Letter": { section: 'staff', name: '打杂的鸡蛋的信件' },
  "Shiba's Letters": { section: 'guests', name: '柴犬的信件' },
  "Lynx's Letters": { section: 'guests', name: '猞猁的信件' },
  'Weaver Girl’s Letters': { section: 'guests', name: '织女的信件' },
  "Halloween Ragdoll's Letters": { section: 'guests', name: '万圣节布偶的信件' },
  "Squiddy's Letters": { section: 'guests', name: '小鱿鱼的信件' },
  "Alicia's Letters": { section: 'guests', name: '艾丽西亚的信件' },
  "Damascus Goat's Letters": { section: 'guests', name: '大马士革山羊的信件' },
  "Prince Secretarybird's Letters": { section: 'guests', name: '蛇鹫王子的信件' },
  "Yorkie Mom's Letters": { section: 'guests', name: '约克夏妈妈的信件' },
  "Amber's Letters": { section: 'guests', name: '琥珀的信件' },
  "Little Koala's Letters": { section: 'guests', name: '小考拉的信件' },
  一页旧手账: { section: 'other', name: '一页旧手账' },
  小狐狸: { section: 'guests', name: '小狐狸的信件' },
  薮猫恋爱笔记: { section: 'guests', name: '薮猫恋爱笔记' },
  小布偶的照片: { section: 'guests', name: '小布偶的照片' },
}

export function letterFamily(entry: Entry) {
  if (entry.letterType === '涨价许可') return { section: 'other', name: '涨价许可' } as const
  return letterFamilies[entry.series ?? ''] ?? { section: entry.letterSection ?? 'other', name: entry.series || '系列待核对' }
}

export const facilityLocations = ['限时', '餐厅', '厨房', '花园', '自助餐厅', '鱼塘', '外卖区', '前院', '露台', '菜园', '壁纸']

export function inFacilityLocation(entry: Entry, location: string) {
  return location === '限时' ? entry.limited === true : entry.area === location
}
