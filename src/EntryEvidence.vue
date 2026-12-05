<script setup lang="ts">
import { computed, ref } from 'vue'
import { ExternalLink } from 'lucide-vue-next'
import { chineseStates, fieldLabel, fieldStates, loadMappings, nameLabels } from './nameEvidence.ts'
import type { Mapping } from './nameEvidence.ts'

const props = defineProps<{ id: string }>()
const database = ref<Record<string, Mapping>>()
const mapping = computed(() => database.value?.[props.id])
const error = ref('')
const loading = ref(false)
const hostname = (url: string) => new URL(url).hostname
const indexedFields = computed(() => {
  const receipt = mapping.value
  if (!receipt) return []
  return Object.entries(receipt.fields).flatMap(([path, index]) => {
    const field = receipt.evidence[index]
    return field && field.status !== 'editorial' && !['en', 'wikiAliases', 'aliases'].includes(path.split('.')[0]) ? [{ path, ...field }] : []
  })
})

async function showEvidence(event: Event) {
  if (!(event.currentTarget as HTMLDetailsElement).open || database.value || loading.value) return
  loading.value = true
  error.value = ''
  try {
    database.value = await loadMappings()
  } catch { error.value = '暂时无法载入字段来源，请合上再展开。' }
  finally { loading.value = false }
}
</script>

<template>
  <details class="detail-section source evidence-panel" @toggle="showEvidence">
    <summary>名称核验与字段来源</summary>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="loading" role="status">正在读取字段来源…</p>
    <template v-if="mapping">
      <div v-for="(label, locale) in nameLabels" :key="locale" class="evidence-row">
        <strong>{{ label }}<template v-if="mapping.names[locale].value"> · {{ mapping.names[locale].value }}</template></strong>
        <span>{{ mapping.names[locale].status === 'indexed' ? '已录入' : chineseStates[mapping.names[locale].status] }}</span>
        <span v-if="mapping.names[locale].reference">{{ mapping.names[locale].reference }}</span>
        <time v-if="mapping.names[locale].checked" :datetime="mapping.names[locale].checked">{{ mapping.names[locale].checked }}</time>
        <a v-for="source in mapping.names[locale].sources" :key="source" :href="source" target="_blank" rel="noopener noreferrer">{{ hostname(source) }} <ExternalLink :size="12" /></a>
      </div>
      <p v-if="mapping.wiki.source" class="evidence-row">
        <a v-if="mapping.wiki.source" :href="mapping.wiki.source" target="_blank" rel="noopener noreferrer">
          {{ mapping.wiki.status === 'index' ? '维基图鉴索引' : '维基条目来源' }} <ExternalLink :size="12" />
        </a>
      </p>
      <details class="evidence-fields">
        <summary>逐字段来源</summary>
        <ul aria-label="逐字段来源">
          <li v-for="field in indexedFields" :key="field.path" class="evidence-row">
            <strong>{{ fieldLabel(field.path) }}</strong><span>{{ fieldStates[field.status] }}</span>
            <span v-if="field.reference">{{ field.reference }}</span>
            <time :datetime="field.checked">{{ field.checked }}</time>
            <a v-for="source in field.sources" :key="source" :href="source" target="_blank" rel="noopener noreferrer">{{ hostname(source) }} <ExternalLink :size="12" /></a>
          </li>
        </ul>
      </details>
    </template>
  </details>
</template>
