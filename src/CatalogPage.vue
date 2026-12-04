<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Bookmark, BookOpen, Check, ChevronLeft, ChevronRight, Grid2X2, List, Search } from 'lucide-vue-next'
import { analyze, levels } from './engine.ts'
import { matches } from './collection.ts'
import { catalogItems } from './catalog.ts'
import type { CatalogLanguage } from './catalog.ts'
import { groups, kinds, statuses, title } from './model.ts'
import type { Entry, Kind, Player, Status } from './model.ts'
import metadata from '../data/metadata.json'
import EntryArt from './EntryArt.vue'

const props = defineProps<{ entries: Entry[]; player: Player; group: string; query: string; searchRevision: number }>()
const emit = defineEmits<{ open: [id: string]; edit: [ids: string[], status?: Status, goal?: boolean] }>()
const query = ref(props.query)
function defaultLanguage(group: string, search: string): CatalogLanguage {
  if (search || group === 'goals') return 'all'
  return group === 'english' ? 'english' : 'localized'
}
const language = ref(defaultLanguage(props.group, props.query))
const kind = ref('')
const status = ref('')
const ready = ref('')
const limit = ref('')
const area = ref('')
const series = ref('')
const attribute = ref('')
const sort = ref('default')
const currency = ref('')
const budget = ref<number | ''>('')
const letterType = ref('')
const goals = ref(props.group === 'goals')
const list = ref(false)
const page = ref(1)
const selected = ref(new Set<string>())
const activeGroup = computed(() => groups.find(x => x.id === props.group))
const scope = computed(() => props.entries.filter(x => !activeGroup.value || activeGroup.value.kinds.includes(x.kind)))
const localizedCount = computed(() => catalogItems(scope.value, 'localized').length)
const alternatives = computed(() => Object.entries(kinds).filter(([key]) => !activeGroup.value || activeGroup.value.kinds.includes(key as Kind)))
const areas = computed(() => [...new Set(scope.value.flatMap(x => x.area ? [x.area] : []))].sort())
const seriesNames = computed(() => [...new Set(scope.value.flatMap(x => x.series && (!area.value || x.area === area.value) ? [x.series] : []))].sort())
const currencies = computed(() => [...new Set(scope.value.flatMap(x => x.price ? [x.price.currency] : []))])
const results = computed(() => catalogItems(scope.value, language.value).filter(x => {
  const personal = props.player.records[x.id]
  if (query.value && !matches(x, query.value)) return false
  if (kind.value && x.kind !== kind.value) return false
  if (status.value && (personal?.status ?? 'missing') !== status.value) return false
  if (ready.value && analyze(x, props.player).level !== ready.value) return false
  if (limit.value === 'season' && !x.season) return false
  if (limit.value === 'event' && !x.limited) return false
  if (limit.value === 'new' && x.version !== metadata.updates[0].version) return false
  if (area.value && x.area !== area.value) return false
  if (series.value && x.series !== series.value) return false
  if (letterType.value && x.letterType !== letterType.value) return false
  if (attribute.value && !x.benefits?.[attribute.value as 'wishes' | 'cod' | 'feature']) return false
  if (currency.value && x.price?.currency !== currency.value) return false
  if (typeof budget.value === 'number' && (!x.price || x.price.amount > budget.value)) return false
  return !goals.value || personal?.goal
}))
const downstreamCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const target of props.entries) {
    if (target.kind !== 'guest' && target.kind !== 'special' && target.kind !== 'booth') continue
    for (const id of new Set(target.conditions?.flatMap(x => x.type === 'entry' ? [x.id] : []))) {
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
  }
  return counts
})
const sorted = computed(() => {
  if (sort.value === 'default') return results.value
  return [...results.value].sort((a, b) => {
    if (sort.value === 'price') return (a.price?.currency ?? '～').localeCompare(b.price?.currency ?? '～', 'zh') || (a.price?.amount ?? Infinity) - (b.price?.amount ?? Infinity)
    if (sort.value === 'sale') return highestSale(b) - highestSale(a)
    if (sort.value === 'guests') return (downstreamCounts.value.get(b.id) ?? 0) - (downstreamCounts.value.get(a.id) ?? 0)
    return title(a).localeCompare(title(b), 'zh-CN')
  })
})
function highestSale(entry: Entry) {
  const reported = entry.details?.['最高收益（Wiki）']
  return entry.raisedSale ?? (typeof reported === 'number' ? reported : entry.sale ?? -1)
}
const pageSize = 24
const last = computed(() => Math.max(1, Math.ceil(sorted.value.length / pageSize)))
const visible = computed(() => sorted.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const picked = computed(() => visible.value.filter(x => selected.value.has(x.id)))
watch(() => props.group, value => {
  kind.value = ''; area.value = ''; series.value = ''; letterType.value = ''
  attribute.value = ''; currency.value = ''; budget.value = ''
  goals.value = value === 'goals'
  language.value = defaultLanguage(value, value ? '' : props.query)
  query.value = value ? '' : props.query
})
watch(() => props.searchRevision, () => {
  query.value = props.query
  language.value = defaultLanguage(props.group, props.query)
  page.value = 1
  selected.value = new Set()
})
watch([language, query, () => props.group, kind, status, ready, limit, area, series, sort, currency, budget, attribute, letterType, goals], () => {
  page.value = 1
  selected.value = new Set()
})
watch(page, () => { selected.value = new Set() })
watch(last, number => { page.value = Math.min(page.value, number) })
function toggle(id: string) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}
function apply(status: Status) {
  emit('edit', picked.value.map(x => x.id), status)
  selected.value = new Set()
}
const condition = (entry: Entry) => analyze(entry, props.player).level
</script>

<template>
  <section class="page">
    <div class="page-title"><div class="category-icon"><BookOpen :size="27" /></div><div><h1>{{ activeGroup?.name ?? '图鉴' }}</h1><p>本站已录入 {{ localizedCount }} 项中文名，另有 {{ scope.length - localizedCount }} 项仅有英文名。国服总数待核验。</p></div></div>
    <p v-if="group === 'customers'" class="coverage-note">本站客人分类包含普通客人、特殊客人、鱼塘摊主和演出嘉宾。</p>
    <p v-else-if="group === 'mementos'" class="coverage-note">本站纪念物分类包含普通纪念物、装扮和海报。活动及隐藏条目仍在补录。</p>
    <div class="tab-line" aria-label="图鉴分类">
      <a href="#catalog" :class="{ active: !activeGroup }">全部分类</a>
      <a v-for="item in groups" :key="item.id" :class="{ active: group === item.id }" :href="'#catalog/' + item.id">{{ item.name }}</a>
    </div>
    <div class="panel filter-panel">
      <div class="filter-row">
        <label class="search-field"><Search :size="17" /><input v-model="query" type="search" aria-label="按名称筛选" :placeholder="language === 'localized' ? '搜索已有中文名的条目' : '中文名、英文名或别名'" /></label>
        <select v-model="language" aria-label="名称收录范围"><option value="localized">已有中文名</option><option value="english">仅有英文名</option><option value="all">全部名称</option></select>
        <select v-model="kind" aria-label="图鉴小类"><option value="">所有小类</option><option v-for="[id, label] in alternatives" :key="id" :value="id">{{ label }}</option></select>
        <select v-model="status" aria-label="收集状态"><option value="">所有状态</option><option v-for="(label, id) in statuses" :key="id" :value="id">{{ label }}</option></select>
        <select v-model="ready" aria-label="解锁条件"><option value="">所有解锁条件</option><option v-for="(label, id) in levels" :key="id" :value="id">{{ label }}</option></select>
        <select v-model="limit" aria-label="限定类型"><option value="">所有版本</option><option value="season">季节相关</option><option value="event">限时条目</option><option value="new">最新公告版本新增</option></select>
        <label class="check-label"><input v-model="goals" type="checkbox" /> 仅收藏目标</label>
      </div>
      <details>
        <summary>更多筛选与排序</summary>
        <div class="filter-row">
          <select v-model="sort" aria-label="排序"><option value="default">默认排序</option><option value="name">按名称</option><option value="price">按货币及购买价格</option><option value="sale">按菜谱最高收益</option><option value="guests">按关联客人数量</option></select>
          <select v-if="areas.length" v-model="area" aria-label="设施区域"><option value="">所有区域</option><option v-for="item in areas" :key="item">{{ item }}</option></select>
          <select v-if="seriesNames.length" v-model="series" aria-label="系列"><option value="">所有系列</option><option v-for="item in seriesNames" :key="item">{{ item }}</option></select>
          <select v-if="!group || group === 'letters'" v-model="letterType" aria-label="信件类型"><option value="">所有信件类型</option><option>独立信件</option><option>系列信件</option><option>涨价许可</option></select>
          <select v-if="areas.length" v-model="attribute" aria-label="设施属性"><option value="">所有设施属性</option><option value="wishes">许愿次数</option><option value="cod">鱼干收益</option><option value="feature">游戏功能</option></select>
          <select v-if="currencies.length" v-model="currency" aria-label="价格货币"><option value="">所有货币</option><option v-for="item in currencies" :key="item">{{ item }}</option></select>
          <input v-if="currencies.length" v-model.number="budget" type="number" min="0" aria-label="最高购买价" placeholder="最高购买价" />
        </div>
      </details>
    </div>
    <div class="catalog-tools">
      <span>当前筛选 {{ sorted.length.toLocaleString() }} 项</span>
      <div class="view-buttons">
        <button class="icon-btn" :aria-pressed="!list" aria-label="卡片网格" @click="list = false"><Grid2X2 :size="18" /></button>
        <button class="icon-btn" :aria-pressed="list" aria-label="列表" @click="list = true"><List :size="19" /></button>
      </div>
    </div>
    <div v-if="visible.length" class="batch-tools">
      <label class="check-label"><input type="checkbox" :checked="picked.length === visible.length" @change="selected = picked.length === visible.length ? new Set() : new Set(visible.map(x => x.id))" /> 选择本页</label>
      <span v-if="picked.length">已选 {{ picked.length }} 项</span>
      <select v-if="picked.length" aria-label="批量修改状态" value="" @change="apply(($event.target as HTMLSelectElement).value as Status)">
        <option value="" disabled>批量修改状态</option><option v-for="(label, key) in statuses" :key="key" :value="key">{{ label }}</option>
      </select>
    </div>
    <div v-if="visible.length" class="entry-grid" :class="{ 'list-mode': list }">
      <article v-for="entry in visible" :key="entry.id" class="entry-card panel" :class="{ 'is-owned': player.records[entry.id]?.status === 'owned' }">
        <div class="card-check"><input type="checkbox" :aria-label="'选择 ' + title(entry)" :checked="selected.has(entry.id)" @change="toggle(entry.id)" /></div>
        <button type="button" class="card-open" @click="emit('open', entry.id)">
          <EntryArt :entry />
          <span class="card-info">
            <span class="eyebrow">{{ kinds[entry.kind] }}<template v-if="entry.area"> · {{ entry.area }}</template></span>
            <strong>{{ title(entry) }}</strong>
            <small>{{ entry.zh ? entry.en : '中文名待补' }}</small>
            <span class="card-note">{{ entry.notes ?? (entry.conditions?.length ? levels[condition(entry)] : entry.conditions ? '已录入获取条件' : '获取条件待核实') }}</span>
          </span>
        </button>
        <div class="entry-actions">
          <button class="status-button" :class="{ owned: player.records[entry.id]?.status === 'owned' }" :aria-label="`${title(entry)}：${statuses[player.records[entry.id]?.status ?? 'missing']}`" @click="emit('edit', [entry.id], player.records[entry.id]?.status === 'owned' ? 'missing' : 'owned')">
            <Check v-if="player.records[entry.id]?.status === 'owned'" :size="14" />{{ statuses[player.records[entry.id]?.status ?? 'missing'] }}
          </button>
          <button class="icon-btn target-button" :aria-label="'收藏目标 ' + title(entry)" :aria-pressed="Boolean(player.records[entry.id]?.goal)" @click="emit('edit', [entry.id], undefined, !player.records[entry.id]?.goal)"><Bookmark :size="17" /></button>
        </div>
      </article>
    </div>
    <div v-else class="empty panel">
      <template v-if="language === 'localized' && localizedCount === 0">
        <p>这个分类的中文名称待补充。</p>
        <button v-if="scope.length" class="link-button" @click="language = 'english'">查看仅有英文名的条目</button>
      </template>
      <template v-else>
        <p>没有符合条件的图鉴条目。</p>
        <button v-if="query.trim() && language !== 'all'" class="link-button" @click="language = 'all'">在全部名称中搜索</button>
      </template>
    </div>
    <div v-if="last > 1" class="pagination">
      <button class="icon-btn" aria-label="上一页" :disabled="page === 1" @click="page--"><ChevronLeft :size="18" /></button>
      <span>第 {{ page }} / {{ last }} 页</span>
      <button class="icon-btn" aria-label="下一页" :disabled="page === last" @click="page++"><ChevronRight :size="18" /></button>
    </div>
  </section>
</template>
