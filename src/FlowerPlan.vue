<script setup lang="ts">
import { computed, ref } from 'vue'
import { title, type Entry, type Player } from './model.ts'
import { flowerReadiness, type flowerPlan } from './smart.ts'

const props = defineProps<{
  groups: ReturnType<typeof flowerPlan>
  index: ReadonlyMap<string, Entry>
  player: Player
  limit?: number
}>()
const readyOnly = ref(false)
const expanded = ref(false)
const plans = computed(() => props.groups.map(group => ({
  ...group,
  rows: group.entries.map(entry => ({ entry, ...flowerReadiness(entry, props.index, props.player) }))
    .filter(row => !readyOnly.value || (group.rank === 0 && row.ready))
})).filter(group => group.rows.length).sort((a, b) => a.rank - b.rank || b.rows.length - a.rows.length))
const visible = computed(() => props.limit && !expanded.value ? plans.value.slice(0, props.limit) : plans.value)
const emit = defineEmits<{ open: [id: string] }>()
</script>

<template>
  <p class="muted">优先列出花种齐全的组合，同等情况下优先覆盖更多顾客。招揽前还需满足各自的其他条件。</p>
  <label class="check-label"><input v-model="readyOnly" type="checkbox" />只看花种齐全且其他条件已满足的顾客</label>
  <p v-if="!plans.length" class="muted">暂无符合条件的顾客。请核对花朵库存和收集记录，或取消筛选查看缺项。</p>
  <div v-for="group in visible" :key="group.flowers" class="vase">
    <strong>{{ group.flowers }} · {{ group.rows.length }} 位</strong>
    <small :class="{ stocked: group.rank === 0 }">{{ group.status }}</small>
    <div v-for="row in group.rows" :key="row.entry.id" class="guest-row">
      <button class="link-button" @click="emit('open', row.entry.id)">{{ title(row.entry) }}</button>
      <span v-if="row.notes.length">{{ row.notes.join(' · ') }}</span>
      <span v-else-if="row.ready && group.rank === 0" class="stocked">可摆花尝试</span>
      <span v-else>其他条件已满足</span>
    </div>
  </div>
  <button v-if="limit && plans.length > limit" class="text-link" @click="expanded = !expanded">
    {{ expanded ? '收起组合' : '查看全部 ' + plans.length + ' 种组合' }}
  </button>
</template>

<style scoped>
p, .vase { font-size: .88rem; }
.vase { padding: 9px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
small { margin-left: 8px; color: var(--muted); }
.stocked { color: var(--green); }
.guest-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 10px; margin-top: 7px; }
.guest-row span { flex: 1 1 130px; font-size: .83rem; }
.check-label { white-space: normal; }
</style>
