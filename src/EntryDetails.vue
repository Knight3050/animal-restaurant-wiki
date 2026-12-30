<script setup lang="ts">
import { guestPosition, partName } from './catalog.ts'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Bookmark, ExternalLink, X } from 'lucide-vue-next'
import { storeProgress, analyze, describe, levels, route } from './engine.ts'
import { collectionStatus, collectionStatuses, combinationText, hasChineseText, kinds, title } from './model.ts'
import { nameDisplayState } from './nameEvidence.ts'
import type { CollectionStatus, Entry, Player } from './model.ts'
import EntryEvidence from './EntryEvidence.vue'

const props = defineProps<{ entry: Entry; player: Player; index: ReadonlyMap<string, Entry> }>()
const emit = defineEmits<{ close: []; open: [id: string]; edit: [ids: string[], status?: CollectionStatus, goal?: boolean] }>()
const dialog = ref<HTMLDialogElement>()
const personal = computed(() => props.player.records[props.entry.id])
const analysis = computed(() => analyze(props.entry, props.player))
const routeSteps = computed(() => route(props.entry, props.index, personal.value?.status === 'owned' ? undefined : props.player))
const name = (id: string) => props.index.has(id) ? title(props.index.get(id)!) : '名称待核对'
const hostname = (url: string) => new URL(url).hostname
const related = computed(() => [...new Set([
  ...(props.entry.related ?? []), ...(props.entry.unlocks ?? []),
  ...[...props.index.values()].filter(x => x.conditions?.some(c => c.type === 'entry' && c.id === props.entry.id)).map(x => x.id),
])].map(id => props.index.get(id)).filter((entry): entry is Entry => Boolean(entry)))
const visibleDetails = computed(() => Object.entries(props.entry.details ?? {}).filter(([label, value]) =>
  hasChineseText(label) && (typeof value === 'number' || hasChineseText(value))))
const resultText = { met: '已满足', missing: '待完成', unavailable: '当前不可满足', unknown: '待确认' }
onMounted(() => dialog.value?.showModal())
watch(() => props.entry.id, async () => { await nextTick(); if (dialog.value) dialog.value.scrollTop = 0 })
</script>

<template>
  <dialog ref="dialog" class="details-dialog" aria-labelledby="entry-title" @close="emit('close')" @click.self="emit('close')">
    <div class="details-content">
      <button class="icon-btn dialog-close" aria-label="关闭详情" autofocus @click="emit('close')"><X :size="20" /></button>
      <div class="detail-head">
        <span class="eyebrow">{{ kinds[entry.kind] }}<template v-if="entry.recipeSection"> · {{ entry.recipeSection }}</template><template v-if="entry.area"> · {{ entry.area }}</template></span>
        <h2 id="entry-title">{{ title(entry) }}</h2>
        <p>{{ nameDisplayState(entry) }}<template v-if="entry.kind === 'guest'"> · {{ guestPosition(entry) }}</template></p>
      </div>
      <div class="detail-actions">
        <select :value="collectionStatus(personal?.status)" aria-label="个人收集状态" @change="emit('edit', [entry.id], ($event.target as HTMLSelectElement).value as CollectionStatus)">
          <option v-for="(label, value) in collectionStatuses" :key="value" :value="value">{{ label }}</option>
        </select>
        <button class="button" :aria-pressed="Boolean(personal?.goal)" @click="emit('edit', [entry.id], undefined, !personal?.goal)"><Bookmark :size="16" /> {{ personal?.goal ? '已设为目标' : '设为目标' }}</button>
        <span class="pill" :data-level="analysis.level">{{ levels[analysis.level] }}</span>
      </div>
      <p v-if="entry.hiddenUntilUnlock" class="muted">隐藏图鉴 · 可能在解锁后才出现在游戏中。</p>
      <p v-if="entry.notes && hasChineseText(entry.notes)">{{ entry.notes }}</p>
      <section v-if="entry.channels?.length" class="detail-section">
        <h3>获取途径</h3>
        <div class="chips"><span v-for="item in entry.channels" :key="item" class="pill">{{ item }}</span></div>
        <p v-if="entry.channels.includes('季节花朵')" class="muted">集齐所需花朵并摆入花瓶后，其他季节也可以尝试招揽。还需满足该顾客的其他条件。</p>
        <p v-else class="muted">包含历史获取途径，限时活动以游戏内开放情况为准。</p>
      </section>
      <p v-if="storeProgress(entry, player)">招牌商店 · {{ storeProgress(entry, player)?.text }}</p>
      <dl v-if="entry.details || entry.price || entry.sale !== undefined || entry.series || entry.version || entry.letterType || entry.facilityType || entry.benefits" class="data-grid">
        <template v-if="entry.series"><dt>系列</dt><dd>{{ entry.series }}<template v-if="entry.sequence"> · 第 {{ entry.sequence }} 封</template></dd></template>
        <template v-if="entry.letterType"><dt>信件类型</dt><dd>{{ entry.letterType }}</dd></template>
        <template v-if="entry.facilityType"><dt>设施类型</dt><dd>{{ partName(entry) }}</dd></template>
        <template v-if="entry.price"><dt>购买价格</dt><dd>{{ entry.price.amount.toLocaleString() }} {{ entry.price.currency }}</dd></template>
        <template v-if="entry.sale !== undefined"><dt>基础售价</dt><dd>{{ entry.sale.toLocaleString() }} 鱼干</dd></template>
        <template v-if="entry.raisedSale !== undefined"><dt>涨价后售价</dt><dd>{{ entry.raisedSale.toLocaleString() }} 鱼干</dd></template>
        <template v-if="entry.benefits?.wishes"><dt>免费许愿</dt><dd>+{{ entry.benefits.wishes }}</dd></template>
        <template v-if="entry.benefits?.cod"><dt>鱼干收益加成</dt><dd>+{{ entry.benefits.cod.toLocaleString() }}</dd></template>
        <template v-if="entry.benefits?.feature"><dt>功能</dt><dd>{{ entry.benefits.feature }}</dd></template>
        <template v-if="entry.version"><dt>游戏版本</dt><dd>{{ entry.version }}</dd></template>
        <template v-for="[label, value] in visibleDetails" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></template>
      </dl>
      <section class="detail-section"><h3>解锁条件</h3>
        <ul v-if="analysis.checks.length" class="condition-list">
          <li v-for="({ condition, result }, i) in analysis.checks" :key="i">
            <button v-if="condition.type === 'entry' && index.has(condition.id)" class="link-button" @click="emit('open', condition.id)">{{ name(condition.id) }}</button>
            <span v-else>{{ describe(condition, name, player) }}</span><small>{{ resultText[result] }}</small>
          </li>
        </ul>
        <p v-if="entry.partial || !entry.conditions" class="muted">还有获取条件待核实。</p>
        <p v-else-if="!entry.conditions.length" class="muted">来源中未列出额外前置条件。</p>
      </section>
      <section v-if="entry.recipes?.length" class="detail-section"><h3>海德薇配方</h3>
        <ul><li v-for="(combination, i) in entry.recipes" :key="i">{{ combinationText(combination) }}</li></ul>
        <p class="muted">配方为 Wiki 或玩家整理，实际掉落存在随机性。</p>
      </section>
      <section v-if="routeSteps.length > 1" class="detail-section"><h3>{{ personal?.status === 'owned' ? '解锁路线' : '剩余解锁路线' }}</h3>
        <ol class="condition-list"><li v-for="step in routeSteps" :key="step.id"><button class="link-button" @click="emit('open', step.id)">{{ title(step) }}</button><small>{{ player.records[step.id]?.status === 'owned' ? '已完成' : levels[analyze(step, player).level] }}</small></li></ol>
      </section>
      <section v-if="related.length" class="detail-section"><h3>关联条目</h3><div class="chips"><button v-for="item in related" :key="item.id" class="pill" @click="emit('open', item.id)">{{ title(item) }}</button></div></section>
      <EntryEvidence :id="entry.id" />
      <section class="detail-section source"><h3>数据来源</h3>
        <p>核对日期 {{ entry.reviewed }} · {{ entry.source.length === 1 && entry.source[0] === 'https://kikinote.net/160179' ? '中文社区攻略' : entry.edition === 'cn' ? '国服' : entry.edition === 'both' ? '国服与国际版' : '国际 Wiki 口径' }}</p>
        <p v-if="entry.sourceReference">{{ entry.sourceReference }}</p>
        <p v-if="entry.limited">有限时获取记录。<template v-if="entry.retired">已标记为绝版。</template></p>
        <a v-for="(url, i) in entry.source" :key="url" :href="url" target="_blank" rel="noopener noreferrer">来源 {{ i + 1 }} · {{ hostname(url) }} <ExternalLink :size="13" /></a>
      </section>
    </div>
  </dialog>
</template>
