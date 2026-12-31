<script setup lang="ts">
import { title } from './model.ts'
import type { flowerPlan } from './smart.ts'

defineProps<{ groups: ReturnType<typeof flowerPlan> }>()
const emit = defineEmits<{ open: [id: string] }>()
</script>

<template>
  <p class="muted">优先列出花种齐全的组合，同等情况下优先覆盖更多顾客。招揽前还需满足各自的其他条件。</p>
  <div v-for="group in groups" :key="group.flowers" class="vase">
    <strong>{{ group.flowers }} · {{ group.entries.length }} 位</strong>
    <small :class="{ stocked: group.rank === 0 }">{{ group.status }}</small>
    <div class="chips">
      <button v-for="entry in group.entries" :key="entry.id" class="pill" @click="emit('open', entry.id)">{{ title(entry) }}</button>
    </div>
  </div>
</template>

<style scoped>
p, .vase { font-size: .88rem; }
.vase { padding: 9px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
small { margin-left: 8px; color: var(--muted); }
.stocked { color: var(--green); }
.chips { margin-top: 6px; }
</style>
