<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronRight, Target } from 'lucide-vue-next'
import { guestPlan } from './smart.ts'
import { kinds, title, type Entry, type Player } from './model.ts'

const props = defineProps<{ entries: Entry[]; player: Player; compact?: boolean; channel?: string }>()
const emit = defineEmits<{ open: [id: string] }>()
const goalsOnly = ref(false)
const expanded = ref(false)
const plan = computed(() => guestPlan(props.entries, props.player, goalsOnly.value, props.channel))
</script>

<template>
  <section class="panel home-panel guest-plan">
    <div class="section-line">
      <h2><Target :size="18" /> 招揽顾客先准备什么</h2>
      <a v-if="compact" class="text-link" href="#smart">更多</a>
      <label v-else class="check-label"><input v-model="goalsOnly" type="checkbox" /> 仅目标顾客</label>
    </div>
    <p class="muted">{{ channel || (goalsOnly ? '目标中' : '本站') }}未获得的顾客共 {{ plan.total }} 位，其中 {{ plan.covered }} 位已录入部分或全部条件。</p>
    <p v-if="plan.items.length" class="muted">优先列出目标顾客需要的项目，再按涉及人数排序。点开可更新收集状态。</p>
    <button v-for="item in plan.items.slice(0, compact ? 3 : expanded ? undefined : 5)" :key="item.entry.id"
      class="home-row" @click="emit('open', item.entry.id)">
      <span><strong>{{ kinds[item.entry.kind] }} · {{ title(item.entry) }}</strong>
        <small>{{ item.guests.map(title).join('、') }}<template v-if="item.goals"> · 含 {{ item.goals }} 位目标</template></small>
      </span>
      <span class="pill">{{ item.guests.length }} 位顾客</span><ChevronRight :size="16" />
    </button>
    <button v-if="!compact && plan.items.length > 5" class="text-link" @click="expanded = !expanded">{{ expanded ? '收起' : '展开全部 ' + plan.items.length + ' 项' }}</button>
    <p v-if="!plan.items.length" class="muted">{{ goalsOnly && !plan.total ? '在顾客详情中把想招揽的顾客设为目标。' : '暂无可列出的前置图鉴，花朵和星级要求可在顾客详情查看。' }}</p>
  </section>
</template>

<style scoped>
.guest-plan { margin: 16px 0; }
.section-line { flex-wrap: wrap; }
.muted { font-size: .88rem; }
.home-row > .pill { flex: none; }
</style>
