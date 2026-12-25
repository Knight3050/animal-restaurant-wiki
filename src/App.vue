<script setup lang="ts">
import GuestPlan from './GuestPlan.vue'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Archive, ArrowRight, Armchair, BookOpen, CalendarDays, ChefHat, ChevronRight, CircleHelp, Compass, Gift, House, Mail, Moon, PawPrint, Search, Sparkles, Sun, Target } from 'lucide-vue-next'
import catalog from '../data/catalog.json'
import defaultCollection from '../data/default-collection.json'
import metadata from '../data/metadata.json'
import { chineseTitle, groups, hasChineseText, kinds, seasons, title } from './model.ts'
import type { Entry, Player, Status } from './model.ts'
import { blank, loadLocalCollection, record, storageKey } from './collection.ts'
import { catalogItems, catalogProgress, catalogTab, catalogTabs, inCatalogTab } from './catalog.ts'
import { levels, recommend } from './engine.ts'
import CatalogPage from './CatalogPage.vue'
import SmartPage from './SmartPage.vue'
import BackupPage from './BackupPage.vue'
import EntryDetails from './EntryDetails.vue'

const entries = catalog as Entry[]
const index = new Map(entries.map(entry => [entry.id, entry]))
const icons = [PawPrint, Gift, Mail, ChefHat, Armchair]
const pages = { home: '收集总览', catalog: '图鉴', smart: '智能推荐', backup: '数据管理' } as const
type Page = keyof typeof pages
const nav = [
  { id: 'home', icon: House }, { id: 'catalog', icon: BookOpen }, { id: 'smart', icon: Compass }, { id: 'backup', icon: Archive },
] as const
const saveError = ref('')
const notify = ref('')
let timer = 0
function announce(message: string) {
  notify.value = message
  window.clearTimeout(timer)
  timer = window.setTimeout(() => { notify.value = '' }, 2800)
}
function savePlayer(value: Player) {
  if (saveError.value.startsWith('无法读取')) return
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ...value, defaultCollectionRevision: defaultCollection.revision }))
    saveError.value = ''
  } catch {
    saveError.value = '浏览器无法自动保存。请到数据管理导出备份。'
  }
}
function loadPlayer() {
  try {
    const { player, initializedDefaults } = loadLocalCollection(localStorage.getItem(storageKey), index, defaultCollection)
    if (initializedDefaults) savePlayer(player)
    return player
  } catch {
    saveError.value = '无法读取本机记录。原始备份仍保留在浏览器内，保存已暂停。'
    return blank()
  }
}
const player = ref<Player>(loadPlayer())
watch(player, savePlayer, { deep: true, flush: 'sync' })
function edit(ids: string[], status?: Status, goal?: boolean) {
  const updated = { ...player.value, records: { ...player.value.records } }
  record(updated, ids, status, goal)
  player.value = updated
  if (ids.length) announce(status ? `已更新 ${ids.length} 项收集记录` : '已更新目标')
}
function restore(value: Player) {
  saveError.value = ''
  player.value = value
  announce('已导入个人收集记录')
}

const theme = ref<'light' | 'dark'>('light')
try {
  theme.value = localStorage.getItem('ar-theme') === 'dark' ? 'dark' : 'light'
} catch { /* Theme remains usable when storage is disabled. */ }
watch(theme, value => {
  document.documentElement.dataset.theme = value
  try { localStorage.setItem('ar-theme', value) } catch { /* Optional preference. */ }
}, { immediate: true })

const page = ref<Page>('home')
const group = ref('')
const subgroup = ref('')
const query = ref('')
const searchRevision = ref(0)
const searchInput = ref<HTMLInputElement>()
const searchText = ref('')
function syncRoute() {
  const [section, filter, tab] = location.hash.slice(1).split('/')
  const nextPage = Object.hasOwn(pages, section) ? section as Page : 'home'
  const nextGroup = nextPage === 'catalog'
    ? (filter === 'goals' || filter === 'search' || groups.some(x => x.id === filter) ? filter : 'customers')
    : ''
  const nextTab = catalogTab(nextGroup, tab)?.id ?? ''
  if (nextPage === page.value && nextGroup === group.value && nextTab === subgroup.value) return
  page.value = nextPage
  group.value = nextGroup
  subgroup.value = nextTab
  if (nextGroup !== 'search') query.value = ''
  detail.value = ''
  window.scrollTo(0, 0)
}
async function search(term = searchText.value) {
  searchText.value = term
  query.value = term.trim()
  location.hash = 'catalog/search'
  syncRoute()
  searchRevision.value++
  await nextTick()
}
function hotkey(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    searchInput.value?.focus()
  }
}
onMounted(() => {
  syncRoute()
  window.addEventListener('hashchange', syncRoute)
  window.addEventListener('keydown', hotkey)
})
onUnmounted(() => {
  window.removeEventListener('hashchange', syncRoute)
  window.removeEventListener('keydown', hotkey)
  window.clearTimeout(timer)
})

const detail = ref('')
const selected = computed(() => index.get(detail.value))
const localized = catalogItems(entries, 'localized')
const count = (list: Entry[]) => catalogProgress(list, player.value)
const total = computed(() => count(localized))
const progress = computed(() => groups.map(group => ({
  ...group, ...count(localized.filter(x => group.kinds.includes(x.kind))),
  rows: catalogTabs[group.id]?.filter(tab => tab.kind).map(tab => ({
    name: tab.name, ...count(localized.filter(x => inCatalogTab(x, tab))),
  })) ?? [],
})))
const seriesProgress = computed(() => {
  const series = new Map<string, Entry[]>()
  for (const entry of localized) {
    if (entry.kind !== 'facility' || !entry.series || !hasChineseText(entry.series)) continue
    const collected = series.get(entry.series) ?? []
    collected.push(entry)
    series.set(entry.series, collected)
  }
  return [...series].map(([name, list]) => ({ name, ...count(list) }))
})
const goals = computed(() => entries.filter(entry => player.value.records[entry.id]?.goal).length)
const recent = computed(() => entries.filter(x => player.value.records[x.id]?.status === 'owned')
  .sort((a, b) => (player.value.records[b.id].obtainedAt ?? player.value.records[b.id].changedAt)
    .localeCompare(player.value.records[a.id].obtainedAt ?? player.value.records[a.id].changedAt)).slice(0, 4))
const daily = computed(() => recommend(entries, player.value).filter(x => chineseTitle(x.entry) && x.level !== 'unknown' && x.level !== 'unavailable').slice(0, 3))
const season = computed(() => player.value.resources.season || seasons[Math.floor(((new Date().getMonth() + 10) % 12) / 3)])
const seasonal = computed(() => localized.filter(x => x.season === season.value && player.value.records[x.id]?.status !== 'owned').slice(0, 4))
const displayedDate = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai' })
const art = `${import.meta.env.BASE_URL}night-cafe.webp`
</script>

<template>
  <div class="shell">
    <header class="site-header">
      <div class="head-inner">
        <a href="#home" class="brand" aria-label="动物餐厅收集手账首页">
          <span class="brand-mark"><PawPrint :size="22" /></span>
          <span>动物餐厅<small>收集手账</small></span>
        </a>
        <nav aria-label="主导航">
          <a v-for="item in nav" :key="item.id" :href="'#' + item.id" :aria-current="page === item.id ? 'page' : undefined">
            <component :is="item.icon" :size="17" /><span>{{ pages[item.id] }}</span>
          </a>
        </nav>
        <div class="header-actions">
          <form class="global-search" @submit.prevent="search()">
            <button type="submit" aria-label="搜索图鉴"><Search :size="17" /></button>
            <input ref="searchInput" v-model="searchText" type="search" placeholder="搜索图鉴…" aria-label="全局搜索" />
            <kbd>Ctrl K</kbd>
          </form>
          <button class="icon-btn theme-button" :aria-label="theme === 'light' ? '深色模式' : '浅色模式'" @click="theme = theme === 'light' ? 'dark' : 'light'">
            <Moon v-if="theme === 'light'" :size="19" /><Sun v-else :size="19" />
          </button>
        </div>
      </div>
    </header>

    <main class="wrap">
      <p v-if="saveError" class="notice error" role="alert">{{ saveError }}</p>
      <template v-if="page === 'home'">
        <section class="hero" :style="{ backgroundImage: 'linear-gradient(90deg,#15392ee8 0%,#15392e75 48%,transparent 74%), url(' + art + ')' }">
          <div class="hero-content">
            <div class="hero-tag"><Sparkles :size="15" /> 动物餐厅 · 图鉴与收藏</div>
            <h1>我的收集手账</h1>
            <p>记录每一位来访的客人，收藏餐厅里的点点滴滴。</p>
            <div class="hero-tools">
              <a href="#catalog" class="button hero-primary"><BookOpen :size="17" /> 浏览图鉴</a>
              <a href="#smart" class="button hero-quiet"><Compass :size="17" /> 解锁推荐</a>
            </div>
          </div>
        </section>

        <GuestPlan :entries :player compact @open="detail = $event" />
        <section class="section overview">
          <div class="section-line"><div><h2>中文图鉴收集进度</h2><p>进度按已录入中文名的条目计算。国服各分类总数待核验。</p></div><a href="#catalog" class="text-link">查看图鉴 <ChevronRight :size="16" /></a></div>
          <div class="summary panel">
            <div class="total-icon"><Target :size="23" /></div>
            <div class="total-copy"><span>中文已获得</span><strong>{{ total.owned }} <small>/ {{ total.total }} 已录入</small></strong></div>
            <div class="total-track"><div><span>已录入条目中剩余 {{ total.remaining }} 项</span><strong>{{ total.percent }}%</strong></div><progress :max="total.total || 1" :value="total.owned" aria-label="中文图鉴收集进度" /></div>
            <a href="#catalog/goals" class="summary-goals"><span><Target :size="17" /> 收藏目标</span><strong>{{ goals }}</strong></a>
          </div>
          <div class="category-grid">
            <a v-for="(item, i) in progress" :key="item.id" :href="'#catalog/' + item.id" class="category panel" :data-tone="i">
              <div class="category-title"><span class="category-icon"><component :is="icons[i]" :size="22" /></span><ChevronRight :size="17" /></div>
              <strong>{{ item.name }}</strong>
              <template v-if="item.total">
                <div class="category-total"><span>{{ item.owned }} <span>/ {{ item.total }}</span></span><span>{{ item.percent }}%</span></div>
                <progress :max="item.total" :value="item.owned" :aria-label="item.name + '中文收集进度'" />
              </template>
              <div class="category-sub">
                <small>{{ item.total ? '已录入条目中剩余 ' + item.remaining + ' 项' : '中文名称待录入' }}</small>
                <small v-for="row in item.rows" :key="row.name">{{ row.name }} <template v-if="row.total"><b>{{ row.owned }}/{{ row.total }}</b><span> · 余 {{ row.remaining }} · {{ row.percent }}%</span></template><template v-else>待录入</template></small>
              </div>
            </a>
          </div>
          <details v-if="seriesProgress.length" class="panel series-panel">
            <summary>家具系列收集进度</summary>
            <ul><li v-for="item in seriesProgress" :key="item.name">{{ item.name }} <strong>{{ item.owned }}/{{ item.total }}</strong> · 剩余 {{ item.remaining }} · {{ item.percent }}%</li></ul>
          </details>
        </section>

        <div class="home-columns section">
          <section class="panel home-panel">
            <div class="section-line"><h2><Sparkles :size="19" /> 今日推荐</h2><a href="#smart" class="text-link">全部 <ChevronRight :size="16" /></a></div>
            <button v-for="item in daily" :key="item.entry.id" class="home-row" @click="detail = item.entry.id">
              <span><strong>{{ title(item.entry) }}</strong><small>{{ levels[item.level] }}</small></span><ChevronRight :size="16" />
            </button>
            <p v-if="!daily.length" class="empty">填写玩家资源后查看解锁建议。</p>
          </section>
          <section class="panel home-panel">
            <div class="section-line"><h2><BookOpen :size="19" /> 最近获得</h2><a href="#catalog" class="text-link">图鉴 <ChevronRight :size="16" /></a></div>
            <button v-for="item in recent" :key="item.id" class="home-row" @click="detail = item.id">
              <span><strong>{{ title(item) }}</strong><small>{{ kinds[item.kind] }}</small></span><ChevronRight :size="16" />
            </button>
            <p v-if="!recent.length" class="empty">在图鉴标记“已获得”后，收集记录会出现在这里。</p>
          </section>
          <section class="panel home-panel">
            <div class="section-line"><h2><CalendarDays :size="19" /> 版本与活动</h2></div>
            <article v-for="event in metadata.updates.slice(0, 2)" :key="event.version" class="news">
              <div><span class="pill">{{ event.version }}</span> <time :datetime="event.date">{{ event.date }}</time></div>
              <strong>{{ event.title }}</strong><p>{{ event.summary }}</p>
              <a class="text-link" :href="event.source" target="_blank" rel="noopener noreferrer">公告 <ArrowRight :size="14" /></a>
            </article>
            <div v-for="event in metadata.events" :key="event.id" class="event-row">
              <span>{{ event.label }}</span>
              <time :datetime="event.end">至 {{ displayedDate.format(new Date(event.end)) }}</time>
            </div>
          </section>
          <section class="panel home-panel">
            <div class="section-line"><h2><Sun :size="19" /> {{ season }}季收集</h2></div>
            <button v-for="item in seasonal" :key="item.id" class="home-row" @click="detail = item.id">
              <span><strong>{{ title(item) }}</strong><small>{{ kinds[item.kind] }}</small></span><ChevronRight :size="16" />
            </button>
            <p v-if="!seasonal.length" class="empty">当前图鉴暂无待收集的{{ season }}季条目。</p>
          </section>
        </div>
      </template>
      <CatalogPage v-else-if="page === 'catalog'" :entries :player :group :subgroup :query :search-revision="searchRevision" @open="detail = $event" @edit="edit" @search="search" />
      <SmartPage v-else-if="page === 'smart'" :entries :player @open="detail = $event" @resources="player = { ...player, resources: $event }" />
      <BackupPage v-else :entries :player :index @restore="restore" />
    </main>

    <footer class="site-footer wrap">
      <span><PawPrint :size="16" /> 动物餐厅收集手账 · 非官方玩家工具</span>
      <span><CircleHelp :size="15" /> 数据截至 {{ metadata.reviewed }} · {{ metadata.coverage }}</span>
    </footer>
    <EntryDetails v-if="selected" :entry="selected" :index :player @close="detail = ''" @open="detail = $event" @edit="edit" />
    <div v-if="notify" role="status" class="toast">{{ notify }}</div>
  </div>
</template>
