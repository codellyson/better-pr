<script setup lang="ts">
import type { GroupSource } from '@pulls.review/core/types'
import type { CommitNav } from '../../composables/useCommitView'
import type { DiffsStore } from '../../stores/types'
import { ACTIONS_BOT_LOGIN } from '@pulls.review/core/github'
import { computed, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { scrollToElement } from '../../composables/scrollToFile'
import { parentForRef } from '../../source-routes'
import { isWide, showGroupSidebar } from '../../state/group-nav'
import { scrollBehavior } from '../../state/smooth-scroll'
import GithubAvatar from '../GithubAvatar.vue'
import NavControls from '../NavControls.vue'
import { CATEGORY_COLOR_CLASS } from './category-icons'
import DiffAnalyzeButton from './DiffAnalyzeButton.vue'
import DiffCollapseMenu from './DiffCollapseMenu.vue'
import DiffCommitSelector from './DiffCommitSelector.vue'
import DiffGroupNav from './DiffGroupNav.vue'
import DiffGroupNavToggle from './DiffGroupNavToggle.vue'
import DiffPrMeta from './DiffPrMeta.vue'
import DiffReviewThreadsToggle from './DiffReviewThreadsToggle.vue'
import DiffShareButton from './DiffShareButton.vue'
import DiffStats from './DiffStats.vue'
import FileListLayoutToggle from './FileListLayoutToggle.vue'
import { countGroupFiles, groupProgress } from './group-utils'
import GroupCategoryIcon from './GroupCategoryIcon.vue'
import PrStatusIcon from './PrStatusIcon.vue'
import IconButton from '../IconButton.vue'
import ProgressRing from '../ProgressRing.vue'

const props = defineProps<{
  document?: Document | ShadowRoot
  store: DiffsStore
  groupsVisable: string[]
  scrollY: number
  descriptionVisible?: boolean
  /** Present when the diff has several commits; `selected` means one of them is being read on its own. */
  commitNav?: CommitNav
}>()

defineEmits<{
  selectDescription: []
  openFiles: []
}>()

const { t } = useI18n()

// `store.diff` is guaranteed set - `DiffsPage` only renders this component once it is.
const meta = computed(() => props.store.diff!)
const hasDescription = computed(() => !!meta.value.description?.trim())
const groups = computed(() => props.store.groups)
// The embedded view keys off the compile-time `PR_EMBED` flag instead of a runtime flag
// threaded down from the store.
const isEmbedded = import.meta.env.PR_EMBED

const aiResult = computed(() => props.store.aiResult)
const analyzeOptions = computed(() => [
  { value: 'rule-based', label: t('pr.rules') },
  { value: aiResult.value?.source ?? 'llm', label: t('pr.ai'), icon: 'i-ph-sparkle-duotone' },
])
// Share is for results the viewer generated - a loaded shared result is credited, not re-shared.
const canShareResult = computed(() => props.store.shared && props.store.llm && aiResult.value && !aiResult.value.sharedBy)

const parent = computed(() => parentForRef(meta.value.ref))

const authorUrl = computed(() => meta.value.author?.url)

const reviews = computed(() => props.store.reviews)
const totalAdditions = computed(() => meta.value.files.reduce((sum, file) => sum + file.additions, 0))
const totalDeletions = computed(() => meta.value.files.reduce((sum, file) => sum + file.deletions, 0))

const headerEl = useTemplateRef<HTMLElement>('headerEl')
const mobileBarEl = useTemplateRef<HTMLElement>('mobileBarEl')
const mobileTabsEl = useTemplateRef<HTMLElement>('mobileTabsEl')

// On wide screens the full header sticks; on narrow screens the PR details scroll away
// and only the compact nav bar sticks at the top.
const stickyEl = computed(() => isWide.value ? headerEl.value : mobileBarEl.value)
defineExpose({ stickyEl })

function scrollToGroup(key: string) {
  scrollToElement((props.document ?? document).getElementById(`group-${key}`))
}

// Keep the currently visible group pill in view inside the narrow horizontal tab strip
// without triggering any vertical page scroll.
watch(() => props.descriptionVisible ? 'description' : props.groupsVisable[0], (activeKey) => {
  const container = mobileTabsEl.value
  if (!container || !activeKey || typeof container.scrollTo !== 'function')
    return
  const target = container.querySelector<HTMLElement>(`[data-mobile-tab="${CSS.escape(activeKey)}"]`)
  if (!target)
    return
  const left = target.offsetLeft - (container.clientWidth - target.clientWidth) / 2
  container.scrollTo({ left: Math.max(0, left), behavior: scrollBehavior.value })
})
</script>

<template>
  <header
    ref="headerEl"
    class="z-nav flex flex-col gap-2 bg-default px-3 py-2 lg:sticky lg:left-0 lg:right-0 lg:top-0 lg:border-b lg:px-4 lg:transition-all"
    :class="isWide && (scrollY > 20 ? 'border-default shadow-sm' : 'border-transparent')"
  >
    <div class="mx-auto max-w-500 w-full flex flex-col gap-1.5">
      <div class="flex flex-col gap-1.5 sm:flex-row sm:items-start lg:items-center sm:justify-between sm:gap-2">
        <div class="min-w-0 flex flex-1 items-start gap-2">
          <IconButton
            v-if="commitNav?.selected"
            icon="i-ph-arrow-left"
            :label="$t('commits.back')"
            class="mt-0.5 shrink-0 text-sm"
            @click="commitNav.select()"
          />
          <!-- One title line tall, so both sit centred on the title's first line even when it wraps. -->
          <div v-else class="flex h-[1lh] shrink-0 items-center gap-1 text-base leading-snug lg:text-lg">
            <IconButton v-if="!isEmbedded" to="/" icon="i-ph-arrow-left" label="Back to inbox (Esc)" compact class="-ml-1" />
            <PrStatusIcon v-if="meta.pullRequest?.state" :state="meta.pullRequest.state" />
          </div>
          <h1 class="min-w-0 flex-1 break-words text-base font-semibold leading-snug lg:text-lg">
            <span>{{ meta.title }}</span>
            <a v-if="meta.label" :href="meta.url" target="_blank" rel="noopener" class="ml-1.5 inline-block text-sm font-normal opacity-65 lg:text-base hover:underline">{{ meta.label }}</a>
            <IconButton
              v-if="store.canRefresh"
              icon="i-ph-arrows-clockwise-duotone"
              :label="$t('common.refresh')"
              class="ml-1 inline-flex shrink-0 align-middle text-sm" @click="store.refresh()"
            />
          </h1>
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          <div
            v-if="aiResult"
            class="flex shrink-0 items-center gap-1.5 text-sm"
          >
            <UTabs
      :model-value="store.analyzeMode"
      :items="analyzeOptions"
      :content="false"
      size="sm"
      class="w-max"
      @update:model-value="store.setAnalyzeMode($event as GroupSource)"
    />
          </div>

          <DiffReviewThreadsToggle
            v-if="reviews"
            :show-threads="reviews.showThreads"
            @update:show-threads="reviews.setShowThreads($event)"
          />
          <div class="shrink-0">
            <NavControls :document="document">
              <DiffCollapseMenu :store="store" />
              <!-- On narrow screens the tree/list toggle lives inside the file tree drawer. -->
              <div class="hidden lg:block">
                <FileListLayoutToggle />
              </div>
              <!-- The sidebar only exists at `lg` and up, so the choice is only offered there. -->
              <div class="hidden lg:block">
                <DiffGroupNavToggle />
              </div>
            </NavControls>
          </div>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <RouterLink v-if="parent && !isEmbedded" :to="parent.route" class="flex items-center gap-1.5 opacity-65 hover:underline">
          <span>{{ parent.label }}</span>
        </RouterLink>
        <span v-if="meta.author" class="flex items-center gap-1.5">
          <span class="opacity-65">{{ $t('pr.by') }}</span>
          <GithubAvatar :login="meta.author.name" :avatar-url="meta.author.avatarUrl" :size="16" />
          <a v-if="authorUrl" :href="authorUrl" target="_blank" rel="noopener" class="opacity-65 hover:underline">{{ meta.author.name }}</a>
          <span v-else class="opacity-65">{{ meta.author.name }}</span>
        </span>
        <span v-if="meta.base && meta.head && !isEmbedded" class="max-w-full flex flex-wrap items-center gap-1 font-mono">
          <span class="max-w-full truncate border border-default rounded bg-muted px-2 py-0.5 text-xs font-mono">{{ meta.base.ref }}</span>
          ←
          <span class="max-w-full truncate border border-default rounded bg-muted px-2 py-0.5 text-xs font-mono">{{ meta.head.ref }}</span>
        </span>
        <DiffCommitSelector v-if="commitNav" :nav="commitNav" />
        <DiffStats v-if="!isWide" :additions="totalAdditions" :deletions="totalDeletions" />
        <span v-if="aiResult?.sharedBy && store.analyzeMode !== 'rule-based'" class="flex items-center gap-1.5 border border-default rounded px-2" :title="aiResult.model">
          <template v-if="aiResult.sharedBy === ACTIONS_BOT_LOGIN">
            {{ $t('pr.sharedAnalysis') }}
          </template>
          <template v-else>
            {{ $t('pr.sharedBy') }}
            <GithubAvatar :login="aiResult.sharedBy" :size="16" />
            {{ aiResult.sharedBy }}
          </template>
        </span>
        <span v-if="store.analysisStale && store.analyzeMode !== 'rule-based'" class="flex items-center gap-1.5 border border-default rounded px-2 text-amber-700 dark:text-amber-400" :title="$t('share.staleTitle')">
          <UIcon name="i-ph-warning-circle-duotone" class="shrink-0" />
          {{ $t('share.staleTitle') }}
        </span>
        <DiffAnalyzeButton v-if="store.llm" :store="store" :document="document" />
        <DiffShareButton v-if="canShareResult" :store="store" :document="document" />
        <DiffPrMeta v-if="showGroupSidebar" class="ml-auto" :store="store" :document="document" />
      </div>
      <div v-if="isWide && !showGroupSidebar" class="flex items-center gap-2 pt-2 text-sm">
        <DiffGroupNav
          class="flex-auto"
          :groups="groups"
          :groups-visable="groupsVisable"
          :reviewed="store.reviewed"
          :has-description="hasDescription"
          :description-visible="descriptionVisible"
          @select="scrollToGroup"
          @select-description="$emit('selectDescription')"
        >
          <DiffPrMeta class="ml-auto self-end pt-2" :store="store" :document="document" />
        </DiffGroupNav>
      </div>
    </div>
  </header>

  <nav
    v-if="!isWide"
    ref="mobileBarEl"
    class="bg-default/95 sticky left-0 right-0 top-0 z-nav border-b border-default px-3 py-1.5 backdrop-blur-sm transition-shadow"
    :class="scrollY > 20 ? 'shadow-sm' : ''"
  >
    <div class="mx-auto max-w-500 w-full flex items-center gap-2 text-sm">
      <button
        type="button"
        class="flex shrink-0 items-center gap-1.5 border border-default rounded-md bg-default px-2 py-1 text-xs text-default transition-colors hover:bg-elevated"
        :aria-label="$t('file.openFileTree')"
        :title="$t('file.openFileTree')"
        @click="$emit('openFiles')"
      >
        <UIcon name="i-ph-sidebar-simple-duotone" class="text-sm" />
        <span class="hidden sm:inline">{{ $t('file.files') }}</span>
      </button>

      <div
        ref="mobileTabsEl"
        class="scrollbar-none min-w-0 flex flex-1 items-center gap-1 overflow-x-auto"
      >
        <button
          v-if="hasDescription"
          type="button"
          data-mobile-tab="description"
          class="flex shrink-0 items-center gap-1 whitespace-nowrap border border-b-2 border-default rounded-t px-2 py-1 text-xs text-default transition-all hover:bg-elevated"
          :class="descriptionVisible ? 'border-b-current bg-elevated opacity-100' : 'opacity-65 hover:opacity-100'"
          :aria-current="descriptionVisible ? 'location' : undefined"
          @click="$emit('selectDescription')"
        >
          <UIcon name="i-ph-text-align-left" />
          <span>{{ $t('pr.description') }}</span>
        </button>
        <button
          v-for="group in groups"
          :key="group.key"
          type="button"
          :data-mobile-tab="group.key"
          class="flex shrink-0 items-center gap-1 whitespace-nowrap border border-b-2 border-default rounded-t px-2 py-1 text-xs transition-all hover:bg-elevated"
          :class="[
            CATEGORY_COLOR_CLASS[group.category],
            groupsVisable.includes(group.key) ? 'border-b-current bg-elevated opacity-100' : 'opacity-65 hover:opacity-100',
          ]"
          :aria-current="groupsVisable.includes(group.key) ? 'location' : undefined"
          @click="scrollToGroup(group.key)"
        >
          <GroupCategoryIcon
            :category="group.category"
            class="text-xs"
            :class="groupsVisable.includes(group.key) ? '' : 'saturate-0'"
          />
          <span class="text-default">{{ group.label }}</span>
          <span class="text-[11px] text-default opacity-50">{{ countGroupFiles(group) }}</span>
          <ProgressRing
            v-if="groupProgress(group, store.reviewed) !== 0"
            :value="groupProgress(group, store.reviewed)"
            :size="12"
            :thickness="2"
            class="text-default"
          />
        </button>
      </div>

      <DiffPrMeta class="shrink-0" compact :store="store" :document="document" />
    </div>
  </nav>
</template>
