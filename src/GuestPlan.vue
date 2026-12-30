<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import GuestBudget from './GuestBudget.vue'
import { ChevronRight, Target } from 'lucide-vue-next'
import { guestPlan, inferredCollection, preparation } from './smart.ts'
import { analyze, describe, levels } from './engine.ts'
import { kinds, title, type Entry, type Player } from './model.ts'

const props = defineProps<{ entries: Entry[]; player: Player; compact?: boolean; channel?: string }>()
const emit = defineEmits<{ open: [id: string] }>()
const goalsOnly = ref(false)
const expanded = ref(false)
const lastOnly = ref(false)
const kind = ref('')
const showSteps = ref(false)
const index = computed(() => new Map(props.entries.map(entry => [entry.id, entry])))
watch([goalsOnly, lastOnly, kind, showSteps, () => props.channel], () => { expanded.value = false })
const plan = computed(() => guestPlan(props.entries, props.player, goalsOnly.value, props.channel))
const pending = computed(() => new Set(inferredCollection(props.entries, props.player).map(row => row.entry.id)))
const matchingItems = computed(() => {
  const matching = plan.value.items.filter(x => !kind.value || x.entry.kind === kind.value)
  if (!lastOnly.value) return matching
  return matching.filter(x => x.last.length).map(x => ({
    ...x, guests: x.last, goals: x.last.filter(g => props.player.records[g.id]?.goal).length,
  })).sort((a, b) => b.goals - a.goals || b.guests.length - a.guests.length)
})
const items = computed(() => matchingItems.value.map(item => ({
  ...item, ...preparation(item.entry, index.value, props.player),
})).filter(item => !showSteps.value || item.steps.length))
</script>

<template>
  <section class="panel home-panel guest-plan">
    <div class="section-line">
      <h2><Target :size="18" /> 招揽顾客先准备什么</h2>
      <a v-if="compact" class="text-link" href="#smart">更多</a>
      <label v-else class="check-label"><input v-model="goalsOnly" type="checkbox" /> 仅目标顾客</label>
    </div>
    <p class="muted">{{ channel || (goalsOnly ? '目标中' : '本站') }}未获得的顾客共 {{ plan.total }} 位，其中 {{ plan.covered }} 位已录入部分或全部条件。</p>
    <GuestBudget v-if="!compact" :entries :index :player :pending :channel :goals-only="goalsOnly"
      @open="emit('open', $event)" />
    <div v-if="!compact" class="filter-row">
      <select v-model="kind" aria-label="前置类型">
        <option value="">全部前置</option>
        <option value="recipe">菜谱</option><option value="facility">设施</option><option value="letter">信件</option>
      </select>
      <label class="check-label"><input v-model="lastOnly" type="checkbox" /> 只差这一项直接条件</label>
      <label class="check-label"><input v-model="showSteps" type="checkbox" /> 还需其他图鉴</label>
    </div>
    <p v-if="lastOnly" class="muted">顾客的其他已知条件均已满足。下方项目本身可能还有前置要求。</p>
    <p v-else-if="items.length" class="muted">先看目标顾客，再按涉及人数排序。{{ plan.incomplete }} 位顾客的条件尚未录全。</p>
    <div v-for="item in items.slice(0, compact ? 3 : expanded ? undefined : 5)" :key="item.entry.id" class="plan-item">
      <button class="home-row" @click="emit('open', item.entry.id)">
        <span><strong>{{ kinds[item.entry.kind] }} · {{ title(item.entry) }}</strong>
          <small v-if="pending.has(item.entry.id)" class="pending">可能已有，建议先核对收藏</small>
          <small v-else-if="!compact && item.entry.price">{{ item.entry.price.amount.toLocaleString() }} {{ item.entry.price.currency }}<template v-if="item.entry.price.currency === '鱼干' && player.resources.cod !== null && item.entry.price.amount > player.resources.cod"> · 还差 {{ (item.entry.price.amount - player.resources.cod).toLocaleString() }} 鱼干</template></small>
          <small v-if="!compact && !pending.has(item.entry.id) && item.requirements.length">
            {{ item.requirements.map(x => describe(x.condition, undefined, player)).join('、') }}
          </small>
          <small v-if="!compact && !lastOnly && item.last.length">其中 {{ item.last.length }} 位只差这一项直接条件</small>
          <small>{{ item.guests.map(title).join('、') }}<template v-if="item.goals"> · 含 {{ item.goals }} 位目标</template></small>
        </span>
        <span class="pill">{{ item.guests.length }} 位顾客</span><ChevronRight :size="16" />
      </button>
      <div v-if="!compact && item.steps.length" class="steps">
        <small>{{ pending.has(item.entry.id) ? '若还没有，先核对' : '还需准备' }}</small>
        <button v-for="step in item.steps" :key="step.id" class="pill" @click="emit('open', step.id)">
          {{ kinds[step.kind] }} · {{ title(step) }} · {{ pending.has(step.id) ? '可能已有' : levels[analyze(step, player).level] }}
        </button>
      </div>
    </div>
    <button v-if="!compact && items.length > 5" class="text-link" @click="expanded = !expanded">{{ expanded ? '收起' : '展开全部 ' + items.length + ' 项' }}</button>
    <p v-if="!items.length" class="muted">{{ goalsOnly && !plan.total ? '在顾客详情中把想招揽的顾客设为目标。' : lastOnly || kind || showSteps ? '没有符合筛选的前置项目，可调整筛选或补充玩家资源。' : '暂无可列出的前置图鉴，花朵和星级要求可在顾客详情查看。' }}</p>
  </section>
</template>

<style scoped>
.plan-item + .plan-item { border-top: 1px solid var(--line); }
.plan-item .home-row { border: 0; }
.steps { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; padding: 0 0 10px; }
.steps .pill { white-space: normal; text-align: left; border: 1px solid var(--line); }
.guest-plan .pending { color: var(--green); font-weight: 600; }
.guest-plan { margin: 16px 0; }
.section-line { flex-wrap: wrap; }
.muted { font-size: .88rem; }
.home-row > .pill { flex: none; }
</style>
