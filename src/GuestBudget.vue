<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { describe } from './engine.ts'
import FlowerPlan from './FlowerPlan.vue'
import { flowerPlan, guestBudget, preparation, sharedGuestGroups, sharedGuestOptions } from './smart.ts'
import { kinds, title, type Entry, type Player } from './model.ts'

const props = defineProps<{
  entries: Entry[]
  index: ReadonlyMap<string, Entry>
  player: Player
  pending: ReadonlySet<string>
  channel?: string
  goalsOnly: boolean
}>()
const emit = defineEmits<{ open: [id: string] }>()
const opened = ref(false)
const query = ref('')
const selected = ref<string[]>([])
watch(query, () => { if (choices.value) choices.value.scrollTop = 0 })
const choices = ref<HTMLElement>()
const available = computed(() => props.entries.filter(x => x.kind === 'guest'
  && props.player.records[x.id]?.status !== 'owned'
  && (!props.channel || x.channels?.includes(props.channel))
  && (!props.goalsOnly || props.player.records[x.id]?.goal)))
const goals = computed(() => available.value.filter(x => props.player.records[x.id]?.goal))
const matches = computed(() => available.value.filter(x => title(x).includes(query.value.trim())))
const guests = computed(() => available.value.filter(x => selected.value.includes(x.id)))
watch(available, list => {
  const valid = new Set(list.map(x => x.id))
  selected.value = selected.value.filter(id => valid.has(id))
})
const budget = computed(() => guestBudget(guests.value, props.index, props.player))
const affordable = ref(false)
const page = ref(1)
const pageSize = 3
const options = computed(() => opened.value && guests.value.length
  ? sharedGuestOptions(available.value, guests.value, props.index, props.player) : [])
const filtered = computed(() => affordable.value ? options.value.filter(x => x.gap === 0) : options.value)
const pages = computed(() => Math.ceil(filtered.value.length / pageSize))
const visible = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize))
const groups = computed(() => sharedGuestGroups(filtered.value))
const visibleGroups = computed(() => groups.value.filter(group => group.some(item => visible.value.includes(item))))
const vases = computed(() => flowerPlan(guests.value, props.player.resources.flowers))
function reminders(guest: Entry, includeFlowers = true) {
  const flowers = (guest.conditions ?? []).filter(c => c.type === 'flowers').map(c => '花瓶摆放 ' + describe(c))
  const other = preparation(guest, props.index, props.player).requirements
    .filter(x => x.condition.type !== 'flowers').map(x => describe(x.condition, undefined, props.player))
  return [...(includeFlowers ? flowers : []), ...other].join(' · ')
}
const notes = computed(() => guests.value.map(guest => ({ guest, text: reminders(guest, false) })).filter(x => x.text))
watch(filtered, () => { page.value = 1 })
watch(() => props.player.resources.cod, value => { if (value == null) affordable.value = false })
const number = (value: number) => value.toLocaleString('zh-CN')
</script>

<template>
  <details class="guest-budget" @toggle="opened = ($event.target as HTMLDetailsElement).open">
    <summary>多位顾客合算<span v-if="guests.length"> · 已选 {{ guests.length }} 位</span></summary>
    <template v-if="opened">
      <p>按招揽途径和目标筛选未获得的顾客。选择仅用于本次估算，不会修改收藏。</p>
      <div class="filter-row">
        <input v-model="query" type="search" aria-label="搜索预算顾客" placeholder="输入顾客名" />
        <button class="text-link" :disabled="!goals.length" @click="selected = goals.map(x => x.id)">选中目标（{{ goals.length }}）</button>
        <button v-if="guests.length" class="text-link" @click="selected = []">清空</button>
      </div>
      <div ref="choices" class="choices">
        <label v-for="entry in matches" :key="entry.id" class="check-label">
          <input v-model="selected" type="checkbox" :value="entry.id" />{{ title(entry) }}
        </label>
        <p v-if="!matches.length">没有匹配的未获得顾客。</p>
      </div>
      <template v-if="guests.length">
        <div class="chips">
          <button v-for="guest in guests" :key="guest.id" class="pill" :aria-label="'移除' + title(guest)"
            @click="selected = selected.filter(id => id !== guest.id)">{{ title(guest) }} ×</button>
        </div>
        <div class="estimate" aria-live="polite">
          <strong v-if="budget.purchases">已知价格合计 {{ number(budget.cod) }} 鱼干</strong>
          <strong v-else>没有可计价的鱼干项目</strong>
          <span v-if="budget.gap !== null">{{ budget.gap ? '还差 ' + number(budget.gap) + ' 鱼干' : '现有鱼干够支付已知费用' }}</span>
          <span v-else-if="budget.purchases">在上方编辑资源，填写持有鱼干即可查看差额。</span>
          <span v-if="budget.stars" class="star-target">
            已知最高门槛 {{ number(budget.stars) }} 星 · {{ budget.starGap === null ? '未填写当前星级' : budget.starGap ? '还差 ' + number(budget.starGap) + ' 星' : '星级已满足' }}
            <button v-for="source in budget.starSources" :key="source.id" class="link-button" @click="emit('open', source.id)">{{ title(source) }}</button>
          </span>
          <span v-if="budget.sharedCod">已扣除重复计算的 {{ number(budget.sharedCod) }} 鱼干</span>
        </div>
        <p>按全部已知前置合算，跳过已获得项目，可能已有的仍计入。{{ budget.items.length - budget.purchases }} 项无鱼干标价，未计入合计。<template v-if="budget.incomplete">{{ budget.incomplete }} 位顾客的条件尚未录全。</template></p>
        <details v-if="vases.length" class="reminders" open>
          <summary>已选顾客的摆花顺序（{{ vases.length }} 种组合）</summary>
          <div><FlowerPlan :groups="vases" :player="player" :index="index" @open="emit('open', $event)" /></div>
        </details>
        <details v-if="notes.length" class="reminders" open>
          <summary>已选顾客的其他要求（{{ notes.length }} 位）</summary>
          <div>
            <p v-for="note in notes" :key="note.guest.id"><b>{{ title(note.guest) }}</b> · {{ note.text }}</p>
          </div>
        </details>
        <section v-if="options.length" class="suggestions" aria-label="共用前置的顾客">
          <div class="filter-row">
            <strong>还可以一起准备（{{ filtered.length }}）</strong>
            <label v-if="player.resources.cod !== null" class="check-label">
              <input v-model="affordable" type="checkbox" /> 只看已知费用在预算内
            </label>
          </div>
          <p>按追加鱼干从低到高排列，每位单独与已选顾客合算。只计算已知价格，其他要求请点顾客名查看。</p>
          <div v-for="group in visibleGroups" :key="group[0].guest.id" class="bundle">
            <strong>{{ group[0].extra.map(title).join('、') }} 只需买一次</strong>
            <span>按已知价格共追加 {{ number(group[0].cod) }} 鱼干，合计 {{ number(budget.cod + group[0].cod) }} 鱼干</span>
            <span v-if="group[0].gap">还差 {{ number(group[0].gap) }} 鱼干</span>
            <div v-for="{ guest } in group" :key="guest.id">
              <b>{{ title(guest) }}</b> {{ reminders(guest) }}<small v-if="guest.partial">（条件待补）</small>
            </div>
            <button class="button" @click="selected.push(...group.map(x => x.guest.id))">一起加入 {{ group.length }} 位</button>
          </div>
          <article v-for="item in visible" :key="item.guest.id" class="candidate">
            <div class="candidate-head">
              <button class="link-button" @click="emit('open', item.guest.id)">{{ title(item.guest) }}</button>
              <button class="button" :aria-label="'加入预算' + title(item.guest)" @click="selected.push(item.guest.id)">加入预算</button>
            </div>
            <strong v-if="item.uncertain">资料待补，无法估算追加费用</strong>
            <strong v-else>追加 {{ number(item.cod) }} 鱼干<template v-if="item.gap"> · 合计还差 {{ number(item.gap) }} 鱼干</template></strong>
            <small>共用 {{ item.shared.map(title).join('、') }}</small>
            <small v-if="item.extra.length">还需 {{ item.extra.map(title).join('、') }}</small>
            <small v-if="item.requirements.length">另需 {{ item.requirements.map(x => describe(x.condition, undefined, player)).join('、') }}</small>
          </article>
          <p v-if="!filtered.length">没有已知费用在预算内的顾客，可取消鱼干筛选查看差额。</p>
          <div v-if="pages > 1" class="pagination">
            <button class="icon-btn" aria-label="上一页顾客建议" :disabled="page === 1" @click="page--"><ChevronLeft :size="18" /></button>
            <span>第 {{ page }} / {{ pages }} 页</span>
            <button class="icon-btn" aria-label="下一页顾客建议" :disabled="page === pages" @click="page++"><ChevronRight :size="18" /></button>
          </div>
        </section>
        <strong v-if="budget.items.length">已选顾客的准备清单</strong>
        <div class="shopping">
          <button v-for="{ entry, guests: users } in budget.items" :key="entry.id" class="home-row" @click="emit('open', entry.id)">
            <span>
              <strong>{{ kinds[entry.kind] }} · {{ title(entry) }}</strong>
              <small>{{ users.map(title).join('、') }}</small>
              <small v-if="pending.has(entry.id)">可能已有，建议先核对</small>
            </span>
            <small>{{ entry.price ? number(entry.price.amount) + ' ' + entry.price.currency : '查看条件' }}</small>
          </button>
        </div>
      </template>
    </template>
  </details>
</template>

<style scoped>
.guest-budget { margin: 10px 0 14px; padding: 12px; border: 1px solid var(--line); border-radius: 12px; }
summary { font-weight: 700; cursor: pointer; color: var(--green); }
p, .estimate span { font-size: .86rem; color: var(--muted); }
input[type=search] { flex: 1; min-width: 110px; width: 100%; }
.choices { max-height: 148px; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fit,minmax(min(120px,100%),1fr)); gap: 5px; margin: 12px 0; }
.choices label { white-space: normal; overflow-wrap: anywhere; min-height: 34px; }
.estimate { display: grid; gap: 4px; padding: 12px; border-radius: 10px; margin-top: 10px; background: var(--green-soft); }
.reminders { margin-bottom: 12px; font-size: .9rem; }
.reminders > div { max-height: 25vh; overflow-y: auto; }
.bundle { display: grid; gap: 6px; padding: 12px; margin-bottom: 10px; background: var(--green-soft); border-radius: 10px; font-size: .88rem; overflow-wrap: anywhere; }
.bundle button { justify-self: start; }
.star-target .link-button { margin-left: 6px; overflow-wrap: anywhere; }
.suggestions { border-top: 1px solid var(--line); padding-top: 12px; margin-bottom: 16px; }
.candidate { display: grid; gap: 5px; padding: 10px 0; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
.candidate-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.candidate-head .button { flex: none; padding: 5px 10px; }
.candidate strong { font-size: .9rem; }
.shopping { max-height: 42vh; overflow-y: auto; }
.shopping .home-row > span { min-width: 0; overflow-wrap: anywhere; }
</style>
