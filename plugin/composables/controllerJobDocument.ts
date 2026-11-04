import { shallowRef } from "vue";
import { indexJobBytes } from "../domain/liveJob";
import { MAX_VIEWER_BYTES, validateViewerText } from "../domain/viewerInput";
export const controllerDocument = shallowRef<{ key: string; name: string; blob: Blob; index: ReturnType<typeof indexJobBytes> } | null>(null);
let generation = 0;
let transfer: AbortController | null = null;
let pending: { key: string; promise: Promise<NonNullable<typeof controllerDocument.value>> } | null = null;
export function invalidateControllerDocument() { generation++; transfer?.abort(); transfer=null; pending = null; controllerDocument.value = null; }
export function loadControllerDocument(key: string, name: string, size: number, download: (signal: AbortSignal) => Promise<ArrayBuffer | Blob>) {
  if (controllerDocument.value?.key === key) return Promise.resolve(controllerDocument.value);
  if (pending?.key === key) return pending.promise;
  if (!Number.isSafeInteger(size) || size <= 0 || size > 128 * 1024 * 1024) return Promise.reject(new Error("Source display budget is 128 MiB. Job execution and byte-position monitoring remain available."));
  transfer?.abort();transfer=new AbortController();const signal=transfer.signal;
  const token = ++generation;
  controllerDocument.value = null;
  const promise = (async () => {
    const payload = await download(signal);
    const blob = payload instanceof Blob ? payload : new Blob([payload]);
    if (token !== generation) throw new Error("Controller document changed during download");
    if (blob.size !== size) throw new Error("Controller file size changed; reload the job document");
    const index: ReturnType<typeof indexJobBytes> = {text: size <= MAX_VIEWER_BYTES ? new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await blob.arrayBuffer()) : "",starts:[],lines:[],size};
    if(index.text) validateViewerText(index.text);
    if(token!==generation)throw new Error("Controller document changed during decode");
    const document = { key, name, blob, index }; controllerDocument.value = document; return document;
  })().finally(() => { if (token === generation) pending = null; });
  pending = { key, promise }; return promise;
}
