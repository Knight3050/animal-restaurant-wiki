<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { inferredCollection } from './smart.ts'
import { title, type Entry, type Player } from './model.ts'

const props = defineProps<{ entries: Entry[]; player: Player }>()
const emit = defineEmits<{ open: [id: string]; confirm: [ids: string[]] }>()
const candidates = computed(() => inferredCollection(props.entries, props.player))
const groups = { recipe: '菜谱', facility: '设施', letter: '信件' } as const
const active = ref<keyof typeof groups>('recipe')
const selected = ref<string[]>([])
const rows = computed(() => candidates.value.filter(row => row.entry.kind === active.value))
watch(candidates, items => {
  selected.value = selected.value.filter(id => items.some(x => x.entry.id === id))
  if (items.length && !rows.value.length) active.value = items[0].entry.kind as keyof typeof groups
}, { immediate: true })
function confirm() {
  const ids = rows.value.filter(x => selected.value.includes(x.entry.id)).map(x => x.entry.id)
  if (ids.length) emit('confirm', ids)
  selected.value = []
}
</script>

<template>
  <details v-if="candidates.length" class="panel review">
    <summary>从已有顾客核对收藏 · {{ candidates.length }} 项待核对</summary>
    <p class="muted">以下项目来自已获得顾客的攻略条件。版本或活动可能有例外，只勾选你确认拥有的项目。切换分类会清空勾选。</p>
    <div class="tab-line" role="group" aria-label="核对分类">
      <button v-for="(label, key) in groups" :key="key" :class="{ active: active === key }"
        :aria-pressed="active === key" @click="active = key; selected = []">
        {{ label }} {{ candidates.filter(x => x.entry.kind === key).length }}
      </button>
    </div>
    <div class="review-items">
      <div v-for="{ entry, guests } in rows" :key="entry.id" class="review-item">
        <label><input v-model="selected" type="checkbox" :value="entry.id" /> {{ title(entry) }}</label>
        <small>依据
          <button v-for="guest in guests" :key="guest.id" class="link-button" @click="emit('open', guest.id)">{{ title(guest) }}</button>
        </small>
      </div>
      <p v-if="!rows.length">本类暂无待核对项目。</p>
    </div>
    <div v-if="rows.length" class="chips">
      <button class="button" @click="selected = selected.length === rows.length ? [] : rows.map(x => x.entry.id)">{{ selected.length === rows.length ? '清空选择' : '全选本类' }}</button>
      <button class="button primary" :disabled="!selected.length" @click="confirm">确认已获得（{{ selected.length }}）</button>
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
