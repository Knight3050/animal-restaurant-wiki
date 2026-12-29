import { hasChineseText } from './model.ts'
import type { ChineseLocale, Entry, NameState } from './model.ts'

export const nameLabels = {
  zhHans: '简体中文', zhHant: '繁体中文',
} as const
export const chineseStates: Record<NameState, string> = {
  original: '已确认游戏原名', provisional: '暂用中文名', unmatched: '尚未匹配',
}
export const fieldStates = {
  corroborated: '已核验', reported: '来源已记载', pending: '待核实',
  'row-source': '按来源记录，字段待复核', editorial: '本站维护',
} as const

export interface NameReceipt {
  value?: string
  status: NameState | 'indexed'
  checked?: string
  sources: string[]
  reference?: string
}

interface FieldReceipt {
  status: keyof typeof fieldStates
  sources: string[]
  checked: string
  reference?: string
}

export interface Mapping {
  wiki: { status: 'page-id' | 'article' | 'index' | 'unmatched'; pageId?: number; title?: string; source?: string }
  names: Record<ChineseLocale, NameReceipt>
  fields: Record<string, number>
  evidence: FieldReceipt[]
}

export function nameState(entry: Entry, locale: ChineseLocale): NameState {
  const recorded = locale === 'zhHans' ? entry.zhHans || entry.zh : entry.zhHant
  return entry.nameStates?.[locale] ?? (recorded ? 'provisional' : 'unmatched')
}

export function nameDisplayState(entry: Entry) {
  if (nameState(entry, 'zhHans') === 'original') return '简体游戏原名'
  if (nameState(entry, 'zhHant') === 'original') return '繁体游戏原名'
  if (nameState(entry, 'zhHans') === 'provisional' || nameState(entry, 'zhHant') === 'provisional') return '暂用中文名'
  return '中文名尚未匹配'
}

let mappings: Promise<Record<string, Mapping>> | undefined
export function loadMappings() {
  mappings ??= fetch(new URL('../data/name-mappings.json', import.meta.url))
    .then(async (response) => {
      if (!response.ok) throw new Error('字段来源暂时无法加载。')
      const data: { schema: number; entries: Record<string, Mapping> } = await response.json()
      if (data.schema !== 1) throw new Error('字段来源格式不正确。')
      return data.entries
    }).catch((error: unknown) => {
      mappings = undefined
      throw error
    })
  return mappings
}

const labels: Record<string, string> = {
  id: '本站条目 ID', pageId: 'Wiki 页面 ID', kind: '分类', en: '英文名', zh: '历史中文名称',
  zhHans: '简体中文名称', zhHant: '繁体中文名称', version: '版本', conditions: '解锁条件',
  related: '关联条目', unlocks: '后续解锁', recipes: '飞信配方', price: '购买价格',
  amount: '金额', currency: '货币', raisedSale: '涨价后售价', sale: '售价', details: '条目信息',
  image: '游戏图片', notes: '补充说明', aliases: '别名', wikiAliases: '历史英文名称', benefits: '设施属性', series: '所属系列', channels: '获取途径', hiddenUntilUnlock: '隐藏图鉴', letterSection: '系列分类',
  recipeSection: '菜谱类别', inferenceIds: '收藏推断依据', area: '区域', facilityType: '设施类型', letterType: '信件类型',
  type: '类型', any: '任一选项', items: '材料', min: '最低要求', start: '起始时间', end: '结束时间',
  label: '说明', material: '材料', level: '等级', url: '图片链接', credit: '署名',
  wishes: '许愿次数', cod: '鱼干收益', feature: '游戏功能',
}
export const fieldLabel = (path: string) => path.split('.').map(part => labels[part] ?? (/^\d+$/.test(part) ? String(Number(part) + 1) : hasChineseText(part) ? part : '字段')).join(' · ')
