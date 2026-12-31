<script setup lang="ts">
import CollectionReview from './CollectionReview.vue'
import GuestPlan from './GuestPlan.vue'
import { computed, reactive, ref, watch } from 'vue'
import { ChevronRight, Compass, Settings2, Sparkles } from 'lucide-vue-next'
import FlowerPlan from './FlowerPlan.vue'
import { flowerPlan, priorityScore, seriesScores } from './smart.ts'
import { storeProgress, groupCombinations, levels, recommend, describe } from './engine.ts'
import { combinationText, kinds, materials, seasons, title } from './model.ts'
import type { Entry, Kind, MaterialId, Player, Resources } from './model.ts'
import { parseResources } from './collection.ts'

const props = defineProps<{ entries: Entry[]; player: Player }>()
const emit = defineEmits<{ open: [id: string]; confirm: [ids: string[], status: 'owned' | 'missing']; resources: [resources: Resources] }>()
const index = computed(() => new Map(props.entries.map(x => [x.id, x])))
const name = (id: string) => index.value.has(id) ? title(index.value.get(id)!) : '名称待核对'
const kind = ref<Kind>('guest')
const mode = ref('')
const guestChannel = ref('')
const guestChannels = computed(() => [...new Set(props.entries.flatMap(x => x.kind === 'guest' ? x.channels ?? [] : []))])
const priority = ref('')
const filters = reactive({ clover: false, whiteRose: false, seasonal: false, goldCan: false, ordinary: false })
const limit = ref(12)
const stockedOnly = ref(false)
watch([kind, priority, mode, filters, guestChannel, stockedOnly], () => { limit.value = 12 })
watch(kind, () => { priority.value = ''; guestChannel.value = '' })
const editing = ref(false)
const error = ref('')
type NumericFields = 'stars' | 'promotion' | 'cod' | 'likes' | 'bells' | 'diamonds'
const draft = ref<Omit<Resources, NumericFields> & Record<NumericFields, number | null | ''>>({ ...props.player.resources })
const fish = ref(props.player.resources.fish?.join('、') ?? '')
const events = ref(props.player.resources.events?.join('、') ?? '')
const fishKnown = ref(props.player.resources.fish !== null)
const flowersKnown = ref(props.player.resources.flowers !== null)
const eventsKnown = ref(props.player.resources.events !== null)
const flowers = ref<MaterialId[]>(props.player.resources.flowers ?? [])
const names = (value: string) => value.split(/[、,，]/).map(item => item.trim()).filter(Boolean)
const baitChoices = computed(() => [...new Set(props.entries.filter(entry => entry.kind === 'booth')
  .flatMap(entry => entry.conditions?.flatMap(c => c.type === 'fish' ? c.any : []) ?? []))])
const selectedBait = computed({
  get: () => names(fish.value),
  set: (items: string[]) => { fish.value = [...new Set(items)].join('、') },
})
watch(() => props.player.resources.fish, value => { if (!value) stockedOnly.value = false })
const numberOrEmpty = (value: number | null | '') => value === '' ? null : value
function saveResources() {
  try {
    emit('resources', parseResources({
      ...draft.value, likes: numberOrEmpty(draft.value.likes),
      bells: numberOrEmpty(draft.value.bells), diamonds: numberOrEmpty(draft.value.diamonds),
      stars: numberOrEmpty(draft.value.stars),
      promotion: numberOrEmpty(draft.value.promotion), cod: numberOrEmpty(draft.value.cod),
      fish: fishKnown.value ? names(fish.value) : null, flowers: flowersKnown.value ? flowers.value : null,
      events: eventsKnown.value ? names(events.value) : null,
    }))
    error.value = ''
    editing.value = false
  } catch (e) { error.value = (e as Error).message }
}
const canUse = (material: MaterialId) => {
  if (filters.ordinary && materials[material][1] !== 'flower') return false
  if (filters.seasonal && materials[material][1] === 'seasonal') return false
  if (material === 'clover' && filters.clover) return false
  if (material === 'whiteRose' && filters.whiteRose) return false
  return material !== 'goldCan' || !filters.goldCan
}
const letterFilters = computed(() => Object.values(filters).some(Boolean))
const recommendations = computed(() => recommend(props.entries, props.player, kind.value,
  kind.value === 'letter' && letterFilters.value ? combo => combo.every(x => !x || canUse(x.material)) : undefined))
const filtered = computed(() => {
  const list = recommendations.value.filter(item => (!mode.value || item.level === mode.value)
    && (!guestChannel.value || item.entry.channels?.includes(guestChannel.value)))
  if (kind.value === 'booth' && stockedOnly.value) {
    return list.filter(item => item.checks.some(x => x.condition.type === 'fish' && x.result === 'met'))
  }
  if (kind.value === 'guest') {
    const score = (item: typeof list[number]) => item.level === 'unavailable' ? 5
      : item.level === 'ready' ? 0 : props.player.records[item.entry.id]?.goal ? 1
      : !item.checks.length ? 4 : item.checks.every(x => x.condition.type === 'manual') ? 3 : 2
    return list.sort((a, b) => score(a) - score(b) || a.missing - b.missing)
  }
  if (priority.value === 'store') {
    const rank = (entry: Entry) => entry.retired ? 4 : storeProgress(entry, props.player)?.rank ?? 3
    return list.sort((a, b) => rank(a.entry) - rank(b.entry))
  }
  if (priority.value === 'series') {
    const scores = seriesScores(props.entries, props.player)
    const score = (entry: Entry) => scores.get(entry.series ?? '') ?? 0
    return list.sort((a, b) => score(b.entry) - score(a.entry))
  }
  if (!priority.value) return list
  return [...list].sort((a, b) => priorityScore(b, priority.value, index.value, props.player) - priorityScore(a, priority.value, index.value, props.player))
})
const combinations = computed(() => groupCombinations(filtered.value.flatMap(item => {
  const combos = item.entry.recipes ?? []
  return combos.length ? [{ entry: item.entry, combinations: combos }] : []
})).slice(0, 6))
const flowerGroups = computed(() => flowerPlan(filtered.value.map(x => x.entry), props.player.resources.flowers))
const tabs: Kind[] = ['guest', 'letter', 'recipe', 'booth', 'facility', 'memento', 'costume', 'poster']
const priorities: Record<string, [string, string][]> = {
  letter: [['recipe', '解锁菜谱'], ['wishes', '解锁许愿池'], ['guest', '解锁客人'], ['letters', '多飞信件']],
  costume: [['store', '优先满足购买要求的装扮']],
  facility: [['wishes', '提高许愿次数'], ['cod', '提高鱼干收益'], ['guest', '解锁客人'], ['feature', '解锁游戏功能'], ['series', '完成家具系列'], ['limited', '限时购买']],
}
</script>

<template>
  <section class="page">
    <div class="page-title"><div class="category-icon"><Compass :size="27" /></div><div><h1>智能推荐</h1><p>查看每个项目的已知条件和可推进的解锁目标。</p></div></div>
    <CollectionReview :entries :player @confirm="(ids, status) => emit('confirm', ids, status)" @open="emit('open', $event)" />
    <section class="panel resources">
      <div class="section-line"><div><h2>玩家资源</h2><p>{{ player.resources.stars?.toLocaleString() ?? '星级未填写' }}<template v-if="player.resources.stars !== null"> 星</template> · {{ player.resources.season ? player.resources.season + '季' : '季节未填写' }} · {{ player.resources.time || '游戏时间未填写' }}</p></div>
      <button class="button" @click="editing = !editing"><Settings2 :size="17" /> {{ editing ? '收起' : '编辑资源' }}</button></div>
      <form v-if="editing" class="resource-form" @submit.prevent="saveResources">
        <label>星级<input v-model.number="draft.stars" type="number" min="0" placeholder="未知" /></label>
        <label>宣传等级<input v-model.number="draft.promotion" type="number" min="0" placeholder="未知" /></label>
        <label>外卖好评<input v-model.number="draft.likes" type="number" min="0" placeholder="未知" /></label>
        <label>持有铃铛<input v-model.number="draft.bells" type="number" min="0" placeholder="未知" /></label>
        <label>持有钻石<input v-model.number="draft.diamonds" type="number" min="0" placeholder="未知" /></label>
        <label>持有鱼干<input v-model.number="draft.cod" type="number" min="0" placeholder="未知" /></label>
        <label>游戏季节<select v-model="draft.season"><option :value="null">未知</option><option v-for="item in seasons" :key="item">{{ item }}</option></select></label>
        <label>当前游戏时间<input v-model="draft.time" type="time" /></label>
        <label>鱼类库存<input v-model="fish" :disabled="!fishKnown" placeholder="如：树枝、鲨鱼" /></label>
        <label class="check-label"><input v-model="fishKnown" type="checkbox" /> 已核对鱼类库存</label>
        <div v-if="fishKnown" class="chips wide bait-options">
          <label v-for="bait in baitChoices" :key="bait" class="check-label"><input v-model="selectedBait" type="checkbox" :value="bait" />{{ bait }}</label>
        </div>
        <label>开放的活动<input v-model="events" :disabled="!eventsKnown" placeholder="以顿号分隔" /></label>
        <label class="check-label"><input v-model="eventsKnown" type="checkbox" /> 已核对当前活动</label>
        <label class="check-label"><input v-model="flowersKnown" type="checkbox" /> 已核对花朵库存</label>
        <div v-if="flowersKnown" class="chips wide"><label v-for="(material, id) in materials" :key="id" class="check-label"><input v-model="flowers" type="checkbox" :value="id" />{{ material[0] }}</label></div>
        <p v-if="error" class="notice error wide">{{ error }}</p>
        <div><button class="button primary" type="submit">保存资源</button></div>
      </form>
    </section>
    <div class="tab-line" aria-label="推荐类型"><button v-for="item in tabs" :key="item" :class="{ active: kind === item }" @click="kind = item">{{ kinds[item] }}</button></div>
    <div v-if="kind === 'guest' && guestChannels.length" class="filter-row">
      <label>招揽途径
        <select v-model="guestChannel" aria-label="招揽途径">
          <option value="">不限途径</option>
          <option v-for="item in guestChannels" :key="item">{{ item }}</option>
        </select>
      </label>
    </div>
    <GuestPlan v-if="kind === 'guest'" :channel="guestChannel" :entries :player @open="emit('open', $event)" />
    <div class="filter-row recommendation-filters">
      <select v-model="mode" aria-label="推荐状态"><option value="">全部状态</option><option v-for="(label, id) in levels" :key="id" :value="id">{{ label }}</option></select>
      <select v-if="priorities[kind]" v-model="priority" aria-label="优先目标"><option value="">综合优先级</option><option v-for="[id, label] in priorities[kind]" :key="id" :value="id">{{ label }}</option></select>
      <label v-if="kind === 'booth'" class="check-label">
        <input v-model="stockedOnly" type="checkbox" :disabled="player.resources.fish === null" />只看有招租材料的摊主
      </label>
      <template v-if="kind === 'letter'">
        <label class="check-label"><input v-model="filters.clover" type="checkbox" /> 不用四叶草</label>
        <label class="check-label"><input v-model="filters.whiteRose" type="checkbox" /> 不用白玫瑰</label>
        <label class="check-label"><input v-model="filters.seasonal" type="checkbox" /> 不用季节花</label>
        <label class="check-label"><input v-model="filters.goldCan" type="checkbox" /> 不用金水壶</label>
        <label class="check-label"><input v-model="filters.ordinary" type="checkbox" /> 仅普通花</label>
      </template>
    </div>
    <section v-if="kind === 'letter' && combinations.length" class="panel collection-combos"><h2><Sparkles :size="18" /> 共用飞信配方</h2>
      <div v-for="item in combinations" :key="combinationText(item.combination)" class="combo"><strong>{{ combinationText(item.combination) }}</strong><div class="chips"><button v-for="entry in item.entries" :key="entry.id" class="pill" @click="emit('open', entry.id)">{{ title(entry) }}</button></div></div>
    </section>
    <section v-if="kind === 'guest' && flowerGroups.length" class="panel collection-combos"><h2><Sparkles :size="18" /> 花瓶组合</h2>
      <FlowerPlan :groups="flowerGroups" :player="player" :index="index" :limit="6" @open="emit('open', $event)" />
    </section>
    <p v-if="kind === 'booth'" class="muted">
      {{ player.resources.fish === null ? '在「编辑资源」核对鱼类库存后可按材料筛选。' : '当前匹配 ' + filtered.length + ' 位摊主。' }}
      招租材料任选一种，名称为中文对照，时段和其他条件待核实。
    </p>
    <div v-if="filtered.length" class="recommend-list">
      <button v-for="item in filtered.slice(0, limit)" :key="item.entry.id" class="panel recommend-row" @click="emit('open', item.entry.id)">
        <span class="recommend-copy"><strong>{{ title(item.entry) }}</strong>
          <template v-if="kind === 'booth'">
            <small v-for="check in item.checks.filter(x => x.condition.type === 'fish' && x.result === 'met')" :key="check.condition.type">
              可用材料 · {{ check.condition.type === 'fish' ? check.condition.any.filter(bait => player.resources.fish?.includes(bait)).join('、') : '' }}
            </small>
          </template>
          <small v-if="item.entry.channels?.length">{{ item.entry.channels.join(' · ') }}</small>
          <small v-if="storeProgress(item.entry, player)">招牌商店 · {{ storeProgress(item.entry, player)?.text }}</small>
          <small v-else-if="item.checks.some(x => x.result !== 'met')">未完成或待确认 · {{ item.checks.filter(x => x.result !== 'met').map(x => describe(x.condition, name, player)).join('、') }}</small>
          <small v-else-if="item.level === 'unknown'">{{ item.checks.length ? '已满足已知条件，其他要求待核实' : '获取条件待补' }}</small>
          <small v-if="item.entry.partial && item.checks.some(x => x.result !== 'met')">仅列出已知条件</small>
          <small v-if="item.after.length">可直接解锁 {{ item.direct }} 项 · 推进 {{ item.advances }} 项 · {{ item.after.slice(0, 4).map(x => title(x.entry)).join('、') }}</small>
          <small v-if="item.entry.price">{{ item.entry.price.amount.toLocaleString() }} {{ item.entry.price.currency }}<template v-if="item.entry.price.currency === '鱼干' && player.resources.cod !== null && item.entry.price.amount > player.resources.cod"> · 鱼干不足</template></small>
        </span>
        <span class="pill" :data-level="item.level">{{ levels[item.level] }}</span><ChevronRight :size="16" />
      </button>
    </div>
    <p v-else class="empty panel">没有符合此筛选的待收集项目。</p>
    <button v-if="filtered.length > limit" class="button load-more" @click="limit += 12">显示更多</button>
  </section>
</template>
