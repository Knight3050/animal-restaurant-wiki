<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Copy, ExternalLink } from 'lucide-vue-next'
import notebook from '../data/catalog-order.json' with { type: 'json' }
import { title } from './model.ts'
import type { Entry } from './model.ts'

const props = defineProps<{ entries: Entry[] }>()
const notebookRows = notebook.regularGuestPages.flatMap((rows, page) =>
  rows.map((cells, row) => ({ cells, sourcePage: page + 1, sourceRow: row + 1 })),
)
import { guestRowsPerPage as rowsPerPage } from './catalog.ts'
const pageCount = Math.ceil(notebookRows.length / rowsPerPage)
const page = ref(1)
const visibleRows = computed(() => notebookRows.slice((page.value - 1) * rowsPerPage, page.value * rowsPerPage))
const selected = ref<{ sourcePage: number; sourceRow: number; displayRow: number; column: number; id: string | null }>()
const name = ref('')
const message = ref('')
const output = ref<HTMLTextAreaElement>()
const index = computed(() => new Map(props.entries.map(entry => [entry.id, entry])))
const workflowUrl = 'https://github.com/Knight3050/animal-restaurant-wiki/actions/workflows/publish-guest.yml'

function label(id: string | null) {
  const entry = id && index.value.get(id)
  return entry ? title(entry) : '???'
}

function pick(rowIndex: number, column: number, id: string | null) {
  const { sourcePage, sourceRow } = visibleRows.value[rowIndex]
  selected.value = { sourcePage, sourceRow, displayRow: rowIndex + 1, column, id }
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
  return JSON.stringify({ page: slot.sourcePage, row: slot.sourceRow, column: slot.column, expectedId: slot.id, expectedName, name: value })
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
    <div class="guest-slot-grid" role="group" aria-label="补录格位">
      <template v-for="(row, y) in visibleRows" :key="y">
        <button v-for="(id, x) in row.cells" :key="x" class="button guest-slot" type="button"
          :aria-label="`第 ${y + 1} 行第 ${x + 1} 格 ${label(id)}`"
          :aria-pressed="selected?.displayRow === y + 1 && selected?.column === x + 1"
          @click="pick(y, x + 1, id)">{{ label(id) }}</button>
      </template>
    </div>
    <div v-if="pageCount > 1" class="guest-slot-controls" role="group" aria-label="补录格位翻页">
      <button class="icon-btn" type="button" aria-label="补录上一页" :disabled="page === 1" @click="page--"><ChevronLeft :size="17" /></button>
      <span aria-live="polite">第 {{ page }} / {{ pageCount }} 页</span>
      <button class="icon-btn" type="button" aria-label="补录下一页" :disabled="page === pageCount" @click="page++"><ChevronRight :size="17" /></button>
    </div>

    <div v-if="selected" class="guest-slot-form">
      <label>第 {{ page }} 页 · 第 {{ selected.displayRow }} 行第 {{ selected.column }} 格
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
