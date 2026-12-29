<script setup lang="ts">
import { guestGrid, guestPosition, recordedSlots } from './catalog.ts'
import { computed, ref, watch } from 'vue'
import { Bookmark, BookOpen, Check, ChevronLeft, ChevronRight, Grid2X2, List, Search } from 'lucide-vue-next'
import { analyze, levels } from './engine.ts'
import { matches } from './collection.ts'
import { nameDisplayState } from './nameEvidence.ts'
import { catalogTab, catalogTabs, facilityLocations, inCatalogTab, inFacilityLocation, letterFamily, letterSections, orderByCatalog } from './catalog.ts'
import type { LetterSection } from './catalog.ts'
import { chineseTitle, collectionStatus, collectionStatuses, groups, hasChineseText, kinds, title } from './model.ts'
import type { CollectionStatus, Entry, Player } from './model.ts'
import pending from '../data/version-pending.json'
import GuestSlotEditor from './GuestSlotEditor.vue'

const props = defineProps<{ entries: Entry[]; player: Player; group: string; subgroup: string; query: string; searchRevision: number }>()
const emit = defineEmits<{ open: [id: string]; edit: [ids: string[], status?: CollectionStatus, goal?: boolean]; search: [query: string] }>()
const query = ref(props.query)
const kind = ref('')
const status = ref<CollectionStatus | ''>('')
const ready = ref('')
const area = ref('')
const series = ref('')
const letterSection = ref<LetterSection>('staff')
const family = ref('')
const facilityLocation = ref('餐厅')
const facilityPart = ref('')
const attribute = ref('')
const currency = ref('')
const budget = ref<number | ''>('')
const goals = ref(props.group === 'goals')
const list = ref(false)
const page = ref(1)
const selected = ref(new Set<string>())
const activeGroup = computed(() => groups.find(x => x.id === props.group))
const tabs = computed(() => catalogTabs[props.group])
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
const partNames: Record<string,string> = {
  'Automatic Sprinkler':'自动洒水器', Bar:'吧台', Barbecue:'烧烤架', Cabinet:'橱柜', 'Coffee Bar':'咖啡台',
  'Cold Food Section':'冷食区', 'Conveyor Belts':'传送带', Counter:'料理台', Cupboard:'碗橱', Curtains:'窗帘',
  'Decor (Floor)':'地面装饰', 'Decor (Wall)':'墙面装饰', Decoration:'装饰', Desk:'桌子', 'Dessert Bar':'甜品台',
  'Display Stand':'展示台', Door:'门', 'Drink Cabinet':'饮料柜', Fence:'篱笆', Fences:'围栏',
  'Field Mat':'田间地垫', 'Field Scarecrows':'稻草人', 'Fixed Wall Decor':'固定墙饰', 'Floor Decorations':'地面装饰',
  'Floor Lamp':'落地灯', Flowerbed:'花圃', Fridge:'冰箱', 'Friends Board':'好友栏', 'Fruit Cabinet':'水果柜',
  Gachapon:'扭蛋机', 'Game Machine':'游戏机', 'Garden Table':'花园餐桌', 'Gathering Long Table':'聚餐长桌',
  'Gathering Table':'聚餐桌', Goods:'杂物', 'House Type':'房屋', 'Ice Cream':'冰淇淋机', 'Kitchen Rack':'厨房置物架',
  'Large Furniture':'大型家具', Lights:'灯光', 'Long Fences':'长围栏', Mailbox:'信箱', Mat:'地垫',
  'Meal Side Cabinet':'餐边柜', 'Mini Warehouses':'小仓库', 'Mysterious Bird Nest':'神秘鸟窝',
  'Mystery Food Trucks':'神秘餐车', 'Open Air Cinema':'露天影院', 'Order Boxes':'订单箱', Oven:'烤箱',
  Path:'小路', 'Pet Houses':'宠物小屋', 'Pet Paradise':'宠物乐园', Plant:'绿植', Plants:'植物',
  'Playbill Board':'海报栏', 'Provision Table':'备餐台', Refrigerator:'冰箱', 'Resting Area':'休息区',
  Seating:'座位', 'Self-serve Drinks':'自助饮料', 'Short Fences':'短围栏', 'Signature Store':'招牌商店',
  Sink:'水槽', 'Sliding Doors':'推拉门', 'Snack Cabinet':'零食柜', 'Snack Counter':'小吃台', Speaker:'喇叭',
  Stairs:'楼梯', Stool:'凳子', Stove:'炉灶', Table:'餐桌', 'Takeout Counter':'外卖柜台', Telescope:'望远镜',
  'Ticket Booth':'售票亭', 'Time Clock':'打卡机', 'Tip Desk':'小费台', 'Trash Can':'垃圾桶', Trophies:'奖杯',
  'Truck-Side Decorations':'餐车装饰', 'Vegetable Racks':'蔬菜架', 'Wall Decor':'墙饰', 'Wall Hangings':'壁挂',
  Wallpaper:'壁纸', 'Water Fountain':'喷泉', Window:'窗户', 'Wishing Well':'许愿池',
}
const partName = (entry: Entry) => entry.facilityType && (partNames[entry.facilityType] ?? entry.facilityType)
const facilityParts = computed(() => [...new Set(locationEntries.value.flatMap(entry => partName(entry) ? [partName(entry)!] : []))])
const scope = computed(() => {
  if (inSeriesLetters.value) return sectionLetters.value.filter(item => letterFamily(item).name === selectedFamily.value)
  if (props.group === 'facilities') return locationEntries.value.filter(item => !facilityPart.value || partName(item) === facilityPart.value)
  return tabEntries.value
})
const byTheme = computed(() => props.group === 'facilities' && !facilityPart.value)
const themeName = (entry: Entry) => entry.series || '主题待核对'
const ordered = computed(() => {
  const entries = orderByCatalog(scope.value, props.group)
  if (!byTheme.value) return entries
  const themes = new Map<string, Entry[]>()
  for (const entry of entries) {
    const name = themeName(entry)
    const theme = themes.get(name)
    if (theme) theme.push(entry)
    else themes.set(name, [entry])
  }
  return [...themes.values()].flat()
})

const referenceTotals: Record<string, number> = { customers: 494, mementos: 1073, letters: 266 }
const gameTotal = computed(() => referenceTotals[props.group])
const hiddenOnly = ref(false)
const recipeSection = ref('')
const hiddenCount = computed(() => scope.value.filter(entry => entry.hiddenUntilUnlock).length)
const gameGroupCount = computed(() => groupEntries.value.filter(chineseTitle).length)
const areas = computed(() => props.group === 'facilities' ? [] : [...new Set(scope.value.flatMap(x => x.area ? [x.area] : []))].sort())
const seriesNames = computed(() => inSeriesLetters.value ? [] : [...new Set(scope.value.flatMap(x => x.series && (!area.value || x.area === area.value) ? [x.series] : []))].sort())
const currencies = computed(() => [...new Set(scope.value.flatMap(x => x.price ? [x.price.currency] : []))])
const results = computed(() => ordered.value.filter(x => {
  const personal = props.player.records[x.id]
  if (recipeSection.value && x.recipeSection !== recipeSection.value) return false
  if (hiddenOnly.value && !x.hiddenUntilUnlock) return false
  if (query.value && !matches(x, query.value)) return false
  if (kind.value && x.kind !== kind.value) return false
  if (status.value && collectionStatus(personal?.status) !== status.value) return false
  if (ready.value && analyze(x, props.player).level !== ready.value) return false
  if (area.value && x.area !== area.value) return false
  if (series.value && x.series !== series.value) return false
  if (attribute.value && !x.benefits?.[attribute.value as 'wishes' | 'cod' | 'feature']) return false
  if (currency.value && x.price?.currency !== currency.value) return false
  if (typeof budget.value === 'number' && (!x.price || x.price.amount > budget.value)) return false
  return !goals.value || personal?.goal
}))
const pageSize = 24
const fixedGrid = computed(() => activeTab.value?.id === 'guest' && !list.value && !query.value.trim()
  && !status.value && !ready.value && !goals.value && results.value.length === tabEntries.value.length)
const layout = computed(() => fixedGrid.value ? guestGrid(results.value) : results.value)
const last = computed(() => Math.max(1, Math.ceil(layout.value.length / pageSize)))
const cells = computed(() => layout.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const visible = computed(() => cells.value.filter((x): x is Entry => x !== null))
const cards = computed(() => cells.value.map((entry, i, entries) => ({
  entry,
  heading: fixedGrid.value && (page.value - 1) * pageSize + i === recordedSlots ? '以下顾客的游戏格位待核对'
    : entry && byTheme.value && (!i || themeName(entries[i - 1]!) !== themeName(entry)) ? themeName(entry) : '',
  status: collectionStatus(entry ? props.player.records[entry.id]?.status : undefined),
})))
const picked = computed(() => visible.value.filter(x => selected.value.has(x.id)))
watch(letterSection, () => { family.value = '' })
watch(facilityLocation, () => { facilityPart.value = ''; series.value = '' })
watch([() => props.group, () => props.subgroup], ([value]) => {
  hiddenOnly.value = false
  recipeSection.value = ''
  kind.value = ''; area.value = ''; series.value = ''
  attribute.value = ''; currency.value = ''; budget.value = ''
  goals.value = value === 'goals'
  query.value = value === 'search' ? props.query : ''
})
watch(() => props.searchRevision, () => {
  query.value = props.query
  page.value = 1
  selected.value = new Set()
})
watch([query, hiddenOnly, recipeSection, () => props.group, () => props.subgroup, letterSection, family, facilityLocation, facilityPart, kind, status, ready, area, series, currency, budget, attribute, goals], () => {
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
function apply(status: CollectionStatus) {
  emit('edit', picked.value.map(x => x.id), status)
  selected.value = new Set()
}
const condition = (entry: Entry) => analyze(entry, props.player).level
</script>

<template>
  <section class="page">
    <div class="page-title"><div class="category-icon"><BookOpen :size="27" /></div><div><h1>{{ group === 'goals' ? '收藏目标' : group === 'search' ? '搜索图鉴' : '图鉴' }}</h1></div></div>
    <div class="tab-line catalog-groups" role="group" aria-label="图鉴分类">
      <a v-for="item in groups" :key="item.id" :class="{ active: group === item.id }" :aria-current="group === item.id ? 'page' : undefined" :href="'#catalog/' + item.id">{{ item.name }}</a>
    </div>
    <div v-if="tabs" class="tab-line catalog-subgroups" role="group" :aria-label="(activeGroup?.name ?? '') + '分类'">
      <a v-for="tab in tabs.filter(t => t.id !== 'unclassified' || groupEntries.some(x => !x.letterType))" :key="tab.id" :class="{ active: activeTab?.id === tab.id }" :aria-current="activeTab?.id === tab.id ? 'page' : undefined" :href="'#catalog/' + group + '/' + tab.id">{{ tab.name }}</a>
    </div>
    <div v-if="group === 'recipes'" class="tab-line catalog-subgroups" role="group" aria-label="菜谱分类">
      <button v-for="section in ['现做','自助','外卖','餐车']" :key="section" type="button"
        :aria-pressed="recipeSection === section" :class="{ active: recipeSection === section }"
        @click="recipeSection = recipeSection === section ? '' : section">{{ section }}</button>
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
    <p v-if="gameTotal" class="coverage-note catalog-coverage">游戏截图 {{ gameTotal }} 项 · 本站{{ activeGroup?.name }}索引 {{ groupEntries.length }} 项，其中 {{ gameGroupCount }} 项有中文名。隐藏条目和版本差异会影响总数。</p>
    <GuestSlotEditor v-if="group === 'customers' && activeTab?.id === 'guest'" :entries />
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
        <select v-if="!activeGroup" v-model="kind" aria-label="图鉴小类"><option value="">所有小类</option><option v-for="(label, id) in kinds" :key="id" :value="id">{{ label }}</option></select>
        <div class="collection-filters" role="group" aria-label="收集状态">
          <button v-for="(label, id) in collectionStatuses" :key="id" class="button" type="button" :aria-pressed="status === id" @click="status = status === id ? '' : id">{{ label }}</button>
        </div>
        <select v-model="ready" aria-label="解锁条件"><option value="">所有解锁条件</option><option v-for="(label, id) in levels" :key="id" :value="id">{{ label }}</option></select>
        <label v-if="hiddenCount || hiddenOnly" class="check-label"><input v-model="hiddenOnly" type="checkbox" /> 仅隐藏图鉴（{{ hiddenCount }}）</label>
        <label class="check-label"><input v-model="goals" type="checkbox" /> 仅收藏目标</label>
      </div>
      <details v-if="areas.length || seriesNames.length || group === 'facilities' || currencies.length">
        <summary>更多筛选</summary>
        <div class="filter-row">
          <select v-if="areas.length" v-model="area" aria-label="设施区域"><option value="">所有区域</option><option v-for="item in areas" :key="item">{{ item }}</option></select>
          <select v-if="seriesNames.length" v-model="series" aria-label="系列"><option value="">所有系列</option><option v-for="item in seriesNames" :key="item">{{ item }}</option></select>
          <select v-if="group === 'facilities' || areas.length" v-model="attribute" aria-label="设施属性"><option value="">所有设施属性</option><option value="wishes">许愿次数</option><option value="cod">鱼干收益</option><option value="feature">游戏功能</option></select>
          <select v-if="currencies.length" v-model="currency" aria-label="价格货币"><option value="">所有货币</option><option v-for="item in currencies" :key="item">{{ item }}</option></select>
          <input v-if="currencies.length" v-model.number="budget" type="number" min="0" aria-label="最高购买价" placeholder="最高购买价" />
        </div>
      </details>
    </div>
    <p class="coverage-note">缺少中文名时显示英文原名。<template v-if="fixedGrid">「???」保留截图位置，不计入条目数。筛选后按匹配结果紧凑排列。</template></p>
    <div class="catalog-tools">
      <span>当前筛选 {{ results.length.toLocaleString() }} 项</span>
      <div class="view-buttons">
        <button class="icon-btn" :aria-pressed="!list" aria-label="卡片网格" @click="list = false"><Grid2X2 :size="18" /></button>
        <button class="icon-btn" :aria-pressed="list" aria-label="列表" @click="list = true"><List :size="19" /></button>
      </div>
    </div>
    <div v-if="visible.length" class="batch-tools">
      <label class="check-label"><input type="checkbox" :checked="picked.length === visible.length" @change="selected = picked.length === visible.length ? new Set() : new Set(visible.map(x => x.id))" /> 选择本页</label>
      <span v-if="picked.length">已选 {{ picked.length }} 项</span>
      <select v-if="picked.length" aria-label="批量修改状态" value="" @change="apply(($event.target as HTMLSelectElement).value as CollectionStatus)">
        <option value="" disabled>批量修改状态</option><option v-for="(label, key) in collectionStatuses" :key="key" :value="key">{{ label }}</option>
      </select>
    </div>
    <div v-if="cells.length" class="entry-grid" :class="{ 'list-mode': list }">
      <template v-for="({ entry, heading, status: entryStatus }, i) in cards" :key="entry?.id ?? i">
      <h2 v-if="heading" class="catalog-theme">{{ heading }}</h2>
      <div v-if="!entry" class="panel unknown-slot" aria-label="格位名称待核对">???</div>
      <article v-else class="entry-card panel" :class="{ 'is-owned': entryStatus === 'owned', 'is-goal': player.records[entry.id]?.goal }">
        <label class="card-check"><input type="checkbox" :aria-label="'选择 ' + title(entry)" :checked="selected.has(entry.id)" @change="toggle(entry.id)" /></label>
        <button type="button" class="card-open" @click="emit('open', entry.id)">
          <span class="card-info">
            <span class="eyebrow">{{ kinds[entry.kind] }}<template v-if="entry.area"> · {{ entry.area }}</template></span>
            <strong>{{ title(entry) }}</strong>
            <small>{{ nameDisplayState(entry) }}<template v-if="entry.kind === 'guest'"> · {{ guestPosition(entry) }}</template></small>
            <span class="card-note">{{ entry.notes && hasChineseText(entry.notes) ? entry.notes : (entry.conditions?.length ? levels[condition(entry)] : entry.conditions ? '已录入获取条件' : '获取条件待核实') }}</span>
          </span>
        </button>
        <div class="entry-actions">
          <button class="status-button" :class="{ owned: entryStatus === 'owned' }" :aria-label="`${title(entry)}：${collectionStatuses[entryStatus]}`" @click="emit('edit', [entry.id], entryStatus === 'owned' ? 'missing' : 'owned')">
            <Check v-if="entryStatus === 'owned'" :size="14" />{{ collectionStatuses[entryStatus] }}
          </button>
          <button class="icon-btn target-button" :aria-label="'收藏目标 ' + title(entry)" :aria-pressed="Boolean(player.records[entry.id]?.goal)" @click="emit('edit', [entry.id], undefined, !player.records[entry.id]?.goal)"><Bookmark :size="17" /></button>
        </div>
      </article>
      </template>
    </div>
    <div v-else class="empty panel">

        <p>没有符合条件的图鉴条目。</p>
        <button v-if="query.trim() && activeGroup" class="link-button" @click="emit('search', query.trim())">搜索整个图鉴</button>
    </div>
    <div v-if="last > 1" class="pagination">
      <button class="icon-btn" aria-label="上一页" :disabled="page === 1" @click="page--"><ChevronLeft :size="18" /></button>
      <span>第 {{ page }} / {{ last }} 页</span>
      <button class="icon-btn" aria-label="下一页" :disabled="page === last" @click="page++"><ChevronRight :size="18" /></button>
    </div>
  </section>
</template>
