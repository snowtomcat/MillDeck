import { ref } from "vue";
import { EVENT_CATEGORIES, normalizeEventFilter, type EventCategory } from "../domain/eventFilter";
const key = "dwccnc.eventFilter.v1";
export const eventCategories = ref<EventCategory[]>([...EVENT_CATEGORIES]);
try { const saved = localStorage.getItem(key); if (saved) eventCategories.value = normalizeEventFilter(JSON.parse(saved)); } catch { /* Session preference remains available. */ }
export function setEventFilter(value: unknown) {
  eventCategories.value = normalizeEventFilter(value);
  try { localStorage.setItem(key, JSON.stringify(eventCategories.value)); } catch { /* Session-only fallback. */ }
}
