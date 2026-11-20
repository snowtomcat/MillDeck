import { ref } from 'vue';
// Outlives route changes, preventing concurrent plugin commands during reset.
export const resetInProgress = ref(false);

export const controllerRecoveryInProgress = ref(false);
