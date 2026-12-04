<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Armchair, Bird, ChefHat, Fish, Gift, Image, Mail, Music2, PawPrint, Shirt, Sparkles } from 'lucide-vue-next'
import type { Entry, Kind } from './model.ts'
const props = defineProps<{ entry: Entry }>()
const failed = ref(false)
watch(() => props.entry.id, () => { failed.value = false })
const icons: Record<Kind, typeof PawPrint> = {
  guest: PawPrint, special: Sparkles, booth: Fish, performer: Music2, memento: Gift, costume: Shirt,
  poster: Image, letter: Mail, recipe: ChefHat, facility: Armchair,
}
const icon = computed(() => props.entry.kind === 'guest' && props.entry.en.includes('Bird') ? Bird : icons[props.entry.kind])
</script>

<template>
  <div class="entry-art" :data-kind="entry.kind">
    <img v-if="entry.image && !failed" :src="entry.image.url" alt="" loading="lazy" decoding="async" @error="failed = true" />
    <component :is="icon" v-else :size="35" :stroke-width="1.45" aria-hidden="true" />
  </div>
</template>
