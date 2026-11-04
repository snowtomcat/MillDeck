// Browser memory only: persists across route changes, never stores a worker.
import { shallowRef } from "vue";
import type { PreparedJob } from "../domain/jobPreparation";
export const previewDocument = shallowRef<{ name: string; text: string; kind: "local" | "synthetic" | "controller"; key?: string } | null>(null);
export const preparedJob = shallowRef<PreparedJob | null>(null);

export const localSourceFile = shallowRef<File | null>(null);
