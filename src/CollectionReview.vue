<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { reviewPriorities } from './smart.ts'
import { title, type Entry, type Player } from './model.ts'

const props = defineProps<{ entries: Entry[]; player: Player }>()
const emit = defineEmits<{ open: [id: string]; confirm: [ids: string[], status: 'owned' | 'missing'] }>()
const candidates = computed(() => reviewPriorities(props.entries, props.player))
const groups = { recipe: '菜谱', facility: '设施', letter: '信件' } as const
const active = ref<keyof typeof groups>('recipe')
const selected = ref<string[]>([])
const relevantOnly = ref(false)
const impactCount = computed(() => candidates.value.filter(row => row.neededBy.length).length)
const scope = computed(() => candidates.value.filter(row => !relevantOnly.value || row.neededBy.length))
const rows = computed(() => scope.value.filter(row => row.entry.kind === active.value))
watch([active, relevantOnly], () => { selected.value = [] })
watch(impactCount, count => { if (!count) relevantOnly.value = false })
watch(scope, items => {
  selected.value = selected.value.filter(id => items.some(x => x.entry.id === id))
  if (items.length && !rows.value.length) active.value = items[0].entry.kind as keyof typeof groups
}, { immediate: true })
function confirm(status: 'owned' | 'missing') {
  const ids = rows.value.filter(x => selected.value.includes(x.entry.id)).map(x => x.entry.id)
  if (ids.length) emit('confirm', ids, status)
  selected.value = []
}
</script>

<template>
  <details v-if="candidates.length" class="panel review">
    <summary>从已有顾客核对收藏 · {{ candidates.length }} 项待核对<span v-if="impactCount">，其中 {{ impactCount }} 项影响推荐</span></summary>
    <p class="muted">以下项目来自已获得顾客的攻略条件。版本或活动可能有例外，请按游戏内实际情况确认。选“未获得”后会继续推荐该项，不再重复询问。切换筛选会清空勾选。</p>
    <label v-if="impactCount" class="check-label"><input v-model="relevantOnly" type="checkbox" /> 只看影响推荐的项目（{{ impactCount }}）</label>
    <div class="tab-line" role="group" aria-label="核对分类">
      <button v-for="(label, key) in groups" :key="key" :class="{ active: active === key }"
        :aria-pressed="active === key" @click="active = key">
        {{ label }} {{ scope.filter(x => x.entry.kind === key).length }}
      </button>
    </div>
    <div class="review-items">
      <div v-for="{ entry, guests, neededBy, goals } in rows" :key="entry.id" class="review-item">
        <label><input v-model="selected" type="checkbox" :value="entry.id" /> {{ title(entry) }}</label>
        <small v-if="neededBy.length">涉及 {{ neededBy.length }} 位未获得顾客<template v-if="goals">，含 {{ goals }} 位目标</template></small>
        <small>依据
          <button v-for="guest in guests" :key="guest.id" class="link-button" @click="emit('open', guest.id)">{{ title(guest) }}</button>
        </small>
      </div>
      <p v-if="!rows.length">本类暂无待核对项目。</p>
    </div>
    <div v-if="rows.length" class="chips">
      <button class="button" @click="selected = selected.length === rows.length ? [] : rows.map(x => x.entry.id)">{{ selected.length === rows.length ? '清空选择' : '全选当前列表' }}</button>
      <button class="button" :disabled="!selected.length" @click="confirm('missing')">确认未获得（{{ selected.length }}）</button>
      <button class="button primary" :disabled="!selected.length" @click="confirm('owned')">确认已获得（{{ selected.length }}）</button>
    </div>
  </details>
</template>

<style scoped>
.review { margin-bottom: 14px; padding: 14px 16px; }
summary { cursor: pointer; color: var(--green); font-weight: 700; }
.review p { margin: 10px 0; font-size: .88rem; }
.review-items { max-height: 42vh; overflow: auto; margin: 10px 0; }
.review-item { padding: 10px 0; border-bottom: 1px solid var(--line); }
.review-item label { display: flex; align-items: center; gap: 8px; cursor: pointer; font-weight: 600; }
.review-item small { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 10px; margin: 4px 0 0 24px; }
</style>
