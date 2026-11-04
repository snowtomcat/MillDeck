/** Browser-local reading only. No upload, controller or filesystem path access. */
const FILE_ACCESS_HINT = "Check file read permissions and access to its parent folders, or copy the file to your Downloads folder and try again. Browser access restrictions may also prevent reading.";

export function readViewerFile(file: Blob, timeoutMs = 15_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reader.onload = reader.onerror = reader.onabort = null;
      if (error) reject(error);
      else if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("The browser did not return G-code text."));
    };
    const timer = setTimeout(() => {
      finish(new Error(`Reading the selected file timed out after 15 seconds. ${FILE_ACCESS_HINT}`));
      if (reader.readyState === FileReader.LOADING) reader.abort();
    }, timeoutMs);
    reader.onload = () => finish();
    reader.onerror = () => finish(new Error(`Cannot read the selected file (${reader.error?.name ?? "FileReader error"}). ${FILE_ACCESS_HINT}`));
    reader.onabort = () => finish(new Error("Reading the selected file was cancelled."));
    try { reader.readAsText(file); }
    catch (error) { finish(new Error(`Cannot read the selected file (${error instanceof Error ? error.name : "FileReader error"}). ${FILE_ACCESS_HINT}`)); }
  });
}
