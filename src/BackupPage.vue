<script setup lang="ts">
import { computed, ref } from 'vue'
import { Archive, Download, FileUp, ListPlus } from 'lucide-vue-next'
import { applyImport, previewJson, previewText } from './collection.ts'
import type { ImportPreview } from './collection.ts'
import type { Entry, Player } from './model.ts'
import { statuses, title } from './model.ts'
import { exportExcel, readExcel } from './excel.ts'

const props = defineProps<{ entries: Entry[]; player: Player; index: ReadonlyMap<string, Entry> }>()
const emit = defineEmits<{ restore: [player: Player] }>()
const preview = ref<ImportPreview>()
const rows = computed(() => Object.entries(preview.value?.records ?? {}))
const text = ref('')
const error = ref('')
const busy = ref(false)
const mode = ref<'merge' | 'replace'>('merge')
const confirmReplace = ref(false)
function show(result: ImportPreview) {
  preview.value = result
  mode.value = 'merge'
  confirmReplace.value = false
}
function download(data: BlobPart, suffix: string, mime: string) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = `动物餐厅收集备份-${new Date().toISOString().slice(0, 10)}.${suffix}`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000)
}
function json() { download(JSON.stringify(props.player, null, 2), 'json', 'application/json') }
async function excel() {
  busy.value = true
  error.value = ''
  try { download(await exportExcel(props.player, props.index), 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') }
  catch (e) { error.value = (e as Error).message }
  finally { busy.value = false }
}
async function file(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = input.files?.[0]
  if (!selected) return
  busy.value = true
  preview.value = undefined
  error.value = ''
  try {
    if (selected.size > 5 * 1024 * 1024) throw new Error('文件大小上限为 5 MB。')
    if (/\.xlsx$/i.test(selected.name)) show(await readExcel(await selected.arrayBuffer(), props.index))
    else if (/\.json$/i.test(selected.name)) show(previewJson(await selected.text(), props.index))
    else throw new Error('请选择 .json 或 .xlsx 文件。')
  } catch (e) { error.value = (e as Error).message }
  finally { busy.value = false; input.value = '' }
}
function importText() {
  error.value = ''
  show(previewText(text.value, props.entries))
}
function restore() {
  if (!preview.value) return
  try {
    emit('restore', applyImport(props.player, preview.value, mode.value))
    preview.value = undefined
  } catch (e) { error.value = (e as Error).message }
}
</script>

<template>
  <section class="page">
    <div class="page-title"><div class="category-icon"><Archive :size="27" /></div><div><h1>数据管理</h1><p>备份、批量登记和恢复本机收集记录。</p></div></div>
    <div class="backup-grid">
      <section class="panel backup-panel"><h2><Download :size="20" /> 导出备份</h2>
        <p>备份包含收集状态、收藏目标、获取时间及玩家资源。</p>
        <div class="chips"><button class="button primary" @click="json">下载 JSON</button><button class="button" :disabled="busy" @click="excel">下载 Excel</button></div>
      </section>
      <section class="panel backup-panel"><h2><FileUp :size="20" /> 导入收藏</h2>
        <p>支持个人名称清单 JSON、本站 JSON 备份及 Excel。预览后确认导入。</p>
        <input type="file" accept=".json,.xlsx" aria-label="选择收集备份" :disabled="busy" @change="file" />
      </section>
      <section class="panel backup-panel wide"><h2><ListPlus :size="20" /> 批量文本登记</h2>
        <p>支持中文、英文和已录入的别名。每行可写一个分类，也可直接写多项名称。</p>
        <textarea v-model="text" aria-label="待导入的图鉴名称" rows="5" placeholder="客人新增：小狐狸、小马驹&#10;信件新增：野餐的照片&#10;菜谱新增：冰毛豆" />
        <button class="button primary" :disabled="!text.trim() || busy" @click="importText">预览文本导入</button>
      </section>
    </div>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <section v-if="preview" class="panel backup-panel import-preview" aria-label="导入预览">
      <h2>导入预览</h2><p>{{ rows.length }} 条记录 · {{ preview.duplicates }} 条重复 · {{ preview.unmatched.length }} 条未匹配</p>
      <p v-if="preview.unknownIds.length" class="notice">有 {{ preview.unknownIds.length }} 个条目暂未出现在当前图鉴，导入时会保留对应的历史 ID。</p>
      <ul v-if="preview.unmatched.length" class="notice"><li v-for="(name, i) in preview.unmatched" :key="i">{{ name }}</li></ul>
      <ul class="import-rows"><li v-for="[id, item] in rows" :key="id"><span>{{ index.has(id) ? title(index.get(id)!) : id }}</span><small>{{ statuses[item.status] }}<template v-if="item.goal"> · 收藏目标</template></small></li></ul>
      <div class="chips">
        <label class="check-label"><input v-model="mode" type="radio" value="merge" /> 合并导入</label>
        <label v-if="preview.full" class="check-label"><input v-model="mode" type="radio" value="replace" /> 覆盖本机记录</label>
        <label v-if="mode === 'replace'" class="check-label"><input v-model="confirmReplace" type="checkbox" /> 确认用这份备份覆盖</label>
      </div>
      <div class="chips"><button class="button primary" :disabled="(!rows.length && mode === 'merge' && !preview.resources) || (mode === 'replace' && !confirmReplace)" @click="restore">确认导入</button><button class="button" @click="preview = undefined">取消</button></div>
    </section>
  </section>
</template>
