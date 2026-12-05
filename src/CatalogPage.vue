<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Bookmark, BookOpen, Check, ChevronLeft, ChevronRight, Grid2X2, List, Search } from 'lucide-vue-next'
import { analyze, levels } from './engine.ts'
import { matches } from './collection.ts'
import { nameDisplayState, nameState } from './nameEvidence.ts'
import { catalogTab, catalogTabs, facilityLocations, inCatalogTab, inFacilityLocation, letterFamily, letterSections } from './catalog.ts'
import type { LetterSection } from './catalog.ts'
import { chineseTitle, groups, hasChineseText, kinds, statuses, title } from './model.ts'
import type { Entry, Player, Status } from './model.ts'
import metadata from '../data/metadata.json'
import pending from '../data/version-pending.json'
import EntryArt from './EntryArt.vue'

const props = defineProps<{ entries: Entry[]; player: Player; group: string; subgroup: string; query: string; searchRevision: number }>()
const emit = defineEmits<{ open: [id: string]; edit: [ids: string[], status?: Status, goal?: boolean]; search: [query: string] }>()
const query = ref(props.query)
const nameFilter = ref('')
const kind = ref('')
const status = ref('')
const ready = ref('')
const limit = ref('')
const area = ref('')
const series = ref('')
const letterSection = ref<LetterSection>('staff')
const family = ref('')
const facilityLocation = ref('餐厅')
const facilityPart = ref('')
const attribute = ref('')
const sort = ref('default')
const currency = ref('')
const budget = ref<number | ''>('')
const goals = ref(props.group === 'goals')
const list = ref(false)
const page = ref(1)
const selected = ref(new Set<string>())
const activeGroup = computed(() => groups.find(x => x.id === props.group))
const tabs = computed(() => catalogTabs[props.group])
const bottomTabs = computed(() => props.group === 'customers' || props.group === 'mementos')
const activeTab = computed(() => catalogTab(props.group, props.subgroup))
const groupEntries = computed(() => props.entries.filter(x => !activeGroup.value || activeGroup.value.kinds.includes(x.kind)))
const tabEntries = computed(() => {
  const tab = activeTab.value
  return tab ? groupEntries.value.filter(entry => inCatalogTab(entry, tab)) : groupEntries.value
})
const inSeriesLetters = computed(() => props.group === 'letters' && props.subgroup === 'series')
const sectionLetters = computed(() => tabEntries.value.filter(item => letterFamily(item).section === letterSection.value))
const letterCategories = computed(() => [...new Set(sectionLetters.value.map(item => letterFamily(item).name))])
const selectedFamily = computed(() => letterCategories.value.includes(family.value) ? family.value : letterCategories.value[0])
const facilityAreas = computed(() => [...new Set([...facilityLocations, ...groupEntries.value.flatMap(entry => entry.area ? [entry.area] : [])])])
const locationEntries = computed(() => tabEntries.value.filter(entry => inFacilityLocation(entry, facilityLocation.value)))
const facilityParts = computed(() => [...new Set(locationEntries.value.flatMap(entry => entry.facilityType ? [entry.facilityType] : []))])
const scope = computed(() => {
  if (inSeriesLetters.value) return sectionLetters.value.filter(item => letterFamily(item).name === selectedFamily.value)
  if (props.group === 'facilities') return locationEntries.value.filter(item => !facilityPart.value || item.facilityType === facilityPart.value)
  return tabEntries.value
})
const localizedCount = computed(() => scope.value.filter(chineseTitle).length)
const gameTotal = computed(() => ({ customers: 494, mementos: 1073 })[props.group as 'customers' | 'mementos'])
const gameGroupCount = computed(() => groupEntries.value.filter(chineseTitle).length)
const areas = computed(() => props.group === 'facilities' ? [] : [...new Set(scope.value.flatMap(x => x.area ? [x.area] : []))].sort())
const seriesNames = computed(() => inSeriesLetters.value ? [] : [...new Set(scope.value.flatMap(x => x.series && hasChineseText(x.series) && (!area.value || x.area === area.value) ? [x.series] : []))].sort())
const currencies = computed(() => [...new Set(scope.value.flatMap(x => x.price ? [x.price.currency] : []))])
const results = computed(() => scope.value.filter(x => {
  const personal = props.player.records[x.id]
  if (!chineseTitle(x) && !personal?.goal && (!personal || personal.status === 'missing') && !query.value.trim()) return false
  if (query.value && !matches(x, query.value)) return false
  if (kind.value && x.kind !== kind.value) return false
  if (status.value && (personal?.status ?? 'missing') !== status.value) return false
  if (nameFilter.value === 'original-hans' && nameState(x, 'zhHans') !== 'original') return false
  if (nameFilter.value === 'original-hant' && nameState(x, 'zhHant') !== 'original') return false
  if (nameFilter.value === 'provisional' && nameState(x, 'zhHans') !== 'provisional' && nameState(x, 'zhHant') !== 'provisional') return false
  if (nameFilter.value === 'unmatched' && (nameState(x, 'zhHans') !== 'unmatched' || nameState(x, 'zhHant') !== 'unmatched')) return false
  if (ready.value && analyze(x, props.player).level !== ready.value) return false
  if (limit.value === 'season' && !x.season) return false
  if (limit.value === 'event' && !x.limited) return false
  if (limit.value === 'new' && x.version !== metadata.updates[0].version) return false
  if (area.value && x.area !== area.value) return false
  if (series.value && x.series !== series.value) return false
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
const byTheme = computed(() => props.group === 'facilities' && !facilityPart.value && sort.value === 'default')
const themeName = (entry: Entry) => entry.series && hasChineseText(entry.series) ? entry.series : '主题待核对'
const sorted = computed(() => {
  if (sort.value === 'default') return byTheme.value ? [...results.value].sort((a, b) => themeName(a).localeCompare(themeName(b), 'zh-CN')) : results.value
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
const cards = computed(() => visible.value.map((entry, i, entries) => ({
  entry,
  heading: byTheme.value && (!i || themeName(entries[i - 1]) !== themeName(entry)) ? themeName(entry) : '',
})))
const picked = computed(() => visible.value.filter(x => selected.value.has(x.id)))
watch(letterSection, () => { family.value = '' })
watch(facilityLocation, () => { facilityPart.value = ''; series.value = '' })
watch([() => props.group, () => props.subgroup], ([value]) => {
  kind.value = ''; area.value = ''; series.value = ''
  attribute.value = ''; currency.value = ''; budget.value = ''
  goals.value = value === 'goals'
  nameFilter.value = ''
  query.value = value === 'search' ? props.query : ''
})
watch(() => props.searchRevision, () => {
  query.value = props.query
  nameFilter.value = ''
  page.value = 1
  selected.value = new Set()
})
watch([nameFilter, query, () => props.group, () => props.subgroup, letterSection, family, facilityLocation, facilityPart, kind, status, ready, limit, area, series, sort, currency, budget, attribute, goals], () => {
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
    <div class="page-title"><div class="category-icon"><BookOpen :size="27" /></div><div><h1>{{ group === 'goals' ? '收藏目标' : group === 'search' ? '搜索图鉴' : '图鉴' }}</h1></div></div>
    <div class="tab-line catalog-groups" aria-label="图鉴分类">
      <a v-for="item in groups" :key="item.id" :class="{ active: group === item.id }" :aria-current="group === item.id ? 'page' : undefined" :href="'#catalog/' + item.id">{{ item.name }}</a>
    </div>
    <div v-if="tabs && !bottomTabs" class="tab-line catalog-subgroups" role="group" :aria-label="(activeGroup?.name ?? '') + '分类'">
      <a v-for="tab in tabs" :key="tab.id" :class="{ active: activeTab?.id === tab.id }" :aria-current="activeTab?.id === tab.id ? 'page' : undefined" :href="'#catalog/' + group + '/' + tab.id">{{ tab.name }}</a>
    </div>
    <template v-if="inSeriesLetters">
      <div class="tab-line catalog-subgroups" role="group" aria-label="系列信件分类">
        <button v-for="(label, id) in letterSections" :key="id" type="button" :aria-pressed="letterSection === id" :class="{ active: letterSection === id }" @click="letterSection = id">{{ label }}</button>
      </div>
      <div v-if="letterCategories.length" class="catalog-level" role="group" aria-label="信件系列">
        <button v-for="item in letterCategories" :key="item" type="button" class="button" :aria-pressed="selectedFamily === item" @click="family = item">{{ item }}</button>
      </div>
    </template>
    <template v-if="group === 'facilities'">
      <div class="tab-line catalog-subgroups location-tabs" role="group" aria-label="设施地点">
        <button v-for="location in facilityAreas" :key="location" type="button" :aria-pressed="facilityLocation === location" :class="{ active: facilityLocation === location }" @click="facilityLocation = location">{{ location }}</button>
      </div>
      <div class="catalog-level" role="group" aria-label="设施部位">
        <button class="button" type="button" :aria-pressed="!facilityPart" @click="facilityPart = ''">按主题</button>
        <button v-for="part in facilityParts" :key="part" class="button" type="button" :aria-pressed="facilityPart === part" @click="facilityPart = part">{{ part }}</button>
      </div>
    </template>
    <p v-if="gameTotal" class="coverage-note catalog-coverage">微信小程序{{ activeGroup?.name }}图鉴 {{ gameTotal }} 项 · 本站{{ activeGroup?.name }}已录入 {{ gameGroupCount }} 项中文名</p>
    <details v-if="group === 'search'" class="panel filter-panel pending-releases">
      <summary>新版本待补充（{{ pending.length }} 批）</summary>
      <ul class="condition-list">
        <li v-for="batch in pending" :key="batch.id">
          <span>{{ batch.label }} · {{ batch.version }}</span>
          <small>待核对 {{ batch.fields.join('、') }}</small>
          <a class="text-link" :href="batch.sources[0]" target="_blank" rel="noopener noreferrer">来源</a>
        </li>
      </ul>
      <a class="text-link" href="https://github.com/Knight3050/animal-restaurant-wiki#核对名称和补录版本" target="_blank" rel="noopener noreferrer">人工补录说明</a>
    </details>
    <div class="panel filter-panel">
      <div class="filter-row">
        <label class="search-field"><Search :size="17" /><input v-model="query" type="search" aria-label="按名称筛选" :placeholder="activeTab ? '搜索' + activeTab.name : '搜索图鉴名称'" /></label>
        <select v-model="nameFilter" aria-label="名称核验状态"><option value="">全部核验状态</option><option value="original-hans">已确认简体原名</option><option value="original-hant">已确认繁体原名</option><option value="provisional">暂用中文名</option><option value="unmatched">中文名尚未匹配</option></select>
        <select v-if="!activeGroup" v-model="kind" aria-label="图鉴小类"><option value="">所有小类</option><option v-for="(label, id) in kinds" :key="id" :value="id">{{ label }}</option></select>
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
          <select v-if="group === 'facilities' || areas.length" v-model="attribute" aria-label="设施属性"><option value="">所有设施属性</option><option value="wishes">许愿次数</option><option value="cod">鱼干收益</option><option value="feature">游戏功能</option></select>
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
      <template v-for="{ entry, heading } in cards" :key="entry.id">
      <h2 v-if="heading" class="catalog-theme">{{ heading }}</h2>
      <article class="entry-card panel" :class="{ 'is-owned': player.records[entry.id]?.status === 'owned' }">
        <div class="card-check"><input type="checkbox" :aria-label="'选择 ' + title(entry)" :checked="selected.has(entry.id)" @change="toggle(entry.id)" /></div>
        <button type="button" class="card-open" @click="emit('open', entry.id)">
          <EntryArt :entry />
          <span class="card-info">
            <span class="eyebrow">{{ kinds[entry.kind] }}<template v-if="entry.area"> · {{ entry.area }}</template></span>
            <strong>{{ title(entry) }}</strong>
            <small>{{ nameDisplayState(entry) }}</small>
            <span class="card-note">{{ entry.notes && hasChineseText(entry.notes) ? entry.notes : (entry.conditions?.length ? levels[condition(entry)] : entry.conditions ? '已录入获取条件' : '获取条件待核实') }}</span>
          </span>
        </button>
        <div class="entry-actions">
          <button class="status-button" :class="{ owned: player.records[entry.id]?.status === 'owned' }" :aria-label="`${title(entry)}：${statuses[player.records[entry.id]?.status ?? 'missing']}`" @click="emit('edit', [entry.id], player.records[entry.id]?.status === 'owned' ? 'missing' : 'owned')">
            <Check v-if="player.records[entry.id]?.status === 'owned'" :size="14" />{{ statuses[player.records[entry.id]?.status ?? 'missing'] }}
          </button>
          <button class="icon-btn target-button" :aria-label="'收藏目标 ' + title(entry)" :aria-pressed="Boolean(player.records[entry.id]?.goal)" @click="emit('edit', [entry.id], undefined, !player.records[entry.id]?.goal)"><Bookmark :size="17" /></button>
        </div>
      </article>
      </template>
    </div>
    <div v-else class="empty panel">
      <p v-if="nameFilter === 'unmatched'">此分类有 {{ scope.length - localizedCount }} 项名称待核对。</p>
      <p v-else-if="!nameFilter && localizedCount === 0 && !query.trim()">这个分类的中文名称待补充。</p>
      <template v-else>
        <p>没有符合条件的图鉴条目。</p>
        <button v-if="query.trim() && activeGroup" class="link-button" @click="emit('search', query.trim())">搜索整个图鉴</button>
      </template>
    </div>
    <div v-if="last > 1" class="pagination">
      <button class="icon-btn" aria-label="上一页" :disabled="page === 1" @click="page--"><ChevronLeft :size="18" /></button>
      <span>第 {{ page }} / {{ last }} 页</span>
      <button class="icon-btn" aria-label="下一页" :disabled="page === last" @click="page++"><ChevronRight :size="18" /></button>
    </div>
    <div v-if="tabs && bottomTabs" class="tab-line catalog-subgroups notebook-tabs" role="group" :aria-label="(activeGroup?.name ?? '') + '分类'">
      <a v-for="tab in tabs" :key="tab.id" :class="{ active: activeTab?.id === tab.id }" :aria-current="activeTab?.id === tab.id ? 'page' : undefined" :href="'#catalog/' + group + '/' + tab.id">{{ tab.name }}</a>
    </div>
  </section>
</template>
