<script setup lang="ts">
import { computed } from 'vue'
import { groupNav } from '../../state/group-nav'
import IconButton from '../IconButton.vue'

// Like DarkToggle: the icon and label name the mode a click switches to.
const sidebar = computed(() => groupNav.value === 'sidebar')
</script>

<template>
  <IconButton
    :icon="sidebar ? 'i-ph-tabs-duotone' : 'i-ph-sidebar-simple-duotone'"
    :label="$t(sidebar ? 'group.navTabs' : 'group.navSidebar')"
    @click="groupNav = sidebar ? 'tabs' : 'sidebar'"
  />
</template>
