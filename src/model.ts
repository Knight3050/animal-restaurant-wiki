export const kinds = {
  guest: '普通客人', special: '特殊客人', booth: '鱼塘摊主', performer: '演出嘉宾',
  memento: '普通纪念物', costume: '装扮', poster: '海报',
  letter: '信件', recipe: '菜谱', facility: '设施',
} as const
export type Kind = keyof typeof kinds
export type ChineseLocale = 'zhHans' | 'zhHant'
export type NameState = 'original' | 'provisional' | 'unmatched'
export const chineseLocales = { zhHans: '简体中文', zhHant: '繁体中文' } as const
export const groups: { id: string; name: string; kinds: Kind[] }[] = [
  { id: 'customers', name: '客人', kinds: ['guest', 'special', 'booth', 'performer'] },
  { id: 'mementos', name: '纪念物', kinds: ['memento', 'costume', 'poster'] },
  { id: 'letters', name: '信件', kinds: ['letter'] },
  { id: 'recipes', name: '菜谱', kinds: ['recipe'] },
  { id: 'facilities', name: '设施', kinds: ['facility'] },
]
export const seasons = ['春', '夏', '秋', '冬'] as const
export type Season = typeof seasons[number]
export const materials = {
  daisy: ['小雏菊', 'flower'], sunflower: ['向日葵', 'flower'], rose: ['红玫瑰', 'flower'], bluebell: ['蓝风铃', 'flower'],
  sakura: ['樱花', 'seasonal'], clover: ['四叶草', 'seasonal'], maple: ['枫叶', 'seasonal'], snowflake: ['雪花', 'seasonal'],
  whiteRose: ['白玫瑰', 'rare'], seed: ['种子', 'seed'], copperCan: ['铜水壶', 'can'], ironCan: ['铁水壶', 'can'], goldCan: ['金水壶', 'can'],
} as const
export type MaterialId = keyof typeof materials
export type Ingredient = { material: MaterialId; level?: number }
export type Combination = [Ingredient | null, Ingredient | null, Ingredient | null]
export type Condition =
  | { type: 'entry'; id: string }
  | { type: 'stars' | 'promotion' | 'likes'; min: number }
  | { type: 'fish'; any: string[] }
  | { type: 'flowers'; items: Ingredient[] }
  | { type: 'season'; any: Season[] }
  | { type: 'time'; start: string; end: string }
  | { type: 'event'; id: string }
  | { type: 'manual'; label: string }
export interface Entry {
  id: string
  kind: Kind
  zh?: string
  zhHans?: string
  zhHant?: string
  nameStates?: Record<ChineseLocale, NameState>
  en: string
  wikiAliases?: string[]
  aliases?: string[]
  source: string[]
  sourceReference?: string
  reviewed: string
  evidence?: 'community' | 'official' | 'in-game'
  edition?: 'international' | 'cn' | 'both'
  version?: string
  image?: { url: string; credit: string }
  notes?: string
  conditions?: Condition[]
  inferenceIds?: string[]
  recipeSection?: '现做' | '自助' | '外卖' | '餐车'
  partial?: boolean
  limited?: boolean
  retired?: boolean
  season?: Season
  recipes?: Combination[]
  unlocks?: string[]
  related?: string[]
  channels?: string[]
  hiddenUntilUnlock?: boolean
  letterSection?: 'staff' | 'guests' | 'other'
  letterType?: '独立信件' | '系列信件' | '涨价许可'
  series?: string
  sequence?: number
  area?: string
  facilityType?: string
  price?: { amount: number; currency: string }
  sale?: number
  raisedSale?: number
  benefits?: { wishes?: number; cod?: number; feature?: string }
  details?: Record<string, string | number>
}
export const statuses = { owned: '已获得', unlocked: '已解锁', missing: '未获得', checking: '待确认' } as const
export type Status = keyof typeof statuses
export const collectionStatuses = { owned: statuses.owned, missing: statuses.missing } as const
export type CollectionStatus = keyof typeof collectionStatuses
export function collectionStatus(status?: Status): CollectionStatus {
  return status === 'owned' ? 'owned' : 'missing'
}
export type RecordEntry = { status: Status; goal: boolean; changedAt: string; obtainedAt?: string }
export interface Resources {
  stars: number | null
  promotion: number | null
  season: Season | null
  time: string
  fish: string[] | null
  flowers: MaterialId[] | null
  events: string[] | null
  cod: number | null
  likes: number | null
  bells: number | null
  diamonds: number | null
}
export interface Player {
  schema: 1
  guestMappingRevision: 2
  records: Record<string, RecordEntry>
  resources: Resources
}
export function chineseTitle(entry: Entry) {
  if (entry.nameStates?.zhHans === 'original') return entry.zhHans
  if (entry.nameStates?.zhHant === 'original') return entry.zhHant
  return entry.zhHans || entry.zh || entry.zhHant
}

export const title = (entry: Entry) => chineseTitle(entry) || entry.en.trim() || '中文名待核对'
export const hasChineseText = (value: string) => /\p{Script=Han}/u.test(value)
export function ingredientText(ingredient: Ingredient | null) {
  return ingredient ? materials[ingredient.material][0] + (ingredient.level ? ` Lv.${ingredient.level}` : '') : '空栏'
}
export const combinationText = (combination: Combination) => combination.map(ingredientText).join(' · ')
