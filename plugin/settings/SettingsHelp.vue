<script setup lang="ts">
import { ref } from 'vue';
defineProps<{ text?: string; label: string }>();
const open=ref(false);
</script>
<template><span class="settings-help"><button type="button" class="settings-help-button" :aria-label="label+' help'" :aria-expanded="open" @click="open=!open">?</button><span v-if="open" class="settings-help-content" role="note"><slot>{{text}}</slot></span></span></template>
