<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Copy, ExternalLink } from 'lucide-vue-next'
import notebook from '../data/catalog-order.json' with { type: 'json' }
import { title } from './model.ts'
import type { Entry } from './model.ts'

const props = defineProps<{ entries: Entry[] }>()
const pages = notebook.regularGuestPages
const page = ref(1)
const selected = ref<{ row: number; column: number; id: string | null }>()
const name = ref('')
const message = ref('')
const output = ref<HTMLTextAreaElement>()
const index = computed(() => new Map(props.entries.map(entry => [entry.id, entry])))
const workflowUrl = 'https://github.com/Knight3050/animal-restaurant-wiki/actions/workflows/publish-guest.yml'

function label(id: string | null) {
  const entry = id && index.value.get(id)
  return entry ? title(entry) : '???'
}

const pageOptions = computed(() => pages.map((rows, i) => {
  const anchor = rows.flat().find(id => id !== null)
  return `第 ${i + 1} 组${anchor ? ' · ' + label(anchor) : ''}`
}))

function pick(row: number, column: number, id: string | null) {
  selected.value = { row, column, id }
  name.value = (id && index.value.get(id)?.zhHans) || ''
  message.value = ''
}

watch(page, () => {
  selected.value = undefined
  message.value = ''
})
watch(name, () => { message.value = '' })

const draft = computed(() => {
  const slot = selected.value
  const value = name.value.trim()
  if (!slot || !value || !/[\p{L}\p{N}]/u.test(value) || Array.from(value).length > 32) return ''
  const expectedName = (slot.id && index.value.get(slot.id)?.zhHans) || null
  if (value === expectedName) return ''
  return JSON.stringify({ page: page.value, row: slot.row, column: slot.column, expectedId: slot.id, expectedName, name: value })
})

async function copyDraft() {
  try {
    await navigator.clipboard.writeText(draft.value)
    message.value = '已复制。请在 GitHub 发布页粘贴。'
  } catch {
    output.value?.focus()
    output.value?.select()
    message.value = '已选中发布内容，请手动复制。'
  }
}
</script>

<template>
  <details class="panel filter-panel guest-slot-editor">
    <summary>补录格位</summary>
    <div class="guest-slot-controls">
      <button class="icon-btn" type="button" aria-label="上一组格位" :disabled="page === 1" @click="page--"><ChevronLeft :size="17" /></button>
      <select v-model="page" aria-label="选择截图组">
        <option v-for="(option, i) in pageOptions" :key="i" :value="i + 1">{{ option }}</option>
      </select>
      <button class="icon-btn" type="button" aria-label="下一组格位" :disabled="page === pages.length" @click="page++"><ChevronRight :size="17" /></button>
    </div>
    <div class="guest-slot-grid" role="group" aria-label="截图格位">
      <template v-for="(row, y) in pages[page - 1]" :key="y">
        <button v-for="(id, x) in row" :key="x" class="button guest-slot" type="button"
          :aria-label="`第 ${y + 1} 行第 ${x + 1} 格 ${label(id)}`"
          :aria-pressed="selected?.row === y + 1 && selected?.column === x + 1"
          @click="pick(y + 1, x + 1, id)">{{ label(id) }}</button>
      </template>
    </div>

    <div v-if="selected" class="guest-slot-form">
      <label>第 {{ page }} 组 · 第 {{ selected.row }} 行第 {{ selected.column }} 格
        <input v-model="name" type="text" aria-label="游戏原名" placeholder="输入游戏里的名字" maxlength="32" />
      </label>
      <template v-if="draft">
        <p>有仓库写入权限的维护者可发布。在 GitHub 选择 <strong>Run workflow</strong> 和 <strong>main</strong>，粘贴到「补录数据」后运行。</p>
        <textarea ref="output" :value="draft" rows="2" readonly aria-label="发布内容" />
        <div class="chips">
          <button class="button primary" type="button" @click="copyDraft"><Copy :size="16" /> 复制发布内容</button>
          <a class="button" :href="workflowUrl" target="_blank" rel="noopener noreferrer">打开发布页 <ExternalLink :size="15" /></a>
          <small v-if="message" role="status">{{ message }}</small>
        </div>
      </template>
    </div>
  </details>
</template>
