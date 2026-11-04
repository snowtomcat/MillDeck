export interface JobContext { machine: string; connected: boolean; idle: boolean }
export interface PreparedJob { id: number; machine: string; path: string; name: string; phase: "uploading" | "ready" | "failed"; error?: string }
export function createJobPreparation(io: {
  context: () => JobContext;
  upload: (path: string, text: string | Blob) => Promise<void>;
  unique: () => string;
  changed: (job: PreparedJob | null) => void;
}) {
  let generation = 0;
  let job: PreparedJob | null = null;
  const publish = (value: PreparedJob | null) => { job = value; io.changed(value); };
  return {
    invalidate() { generation++; publish(null); },
    current() { return job; },
    async prepare(name: string, text: string | Blob) {
      const id = ++generation, context = io.context();
      publish(null);
      if (!context.connected || !context.idle) throw new Error("Prepare a job only while connected and idle");
      const safeName = name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100) || "job.g";
      const path = `0:/gcodes/dwccnc-${io.unique()}-${safeName}`;
      const candidate: PreparedJob = { id, machine: context.machine, path, name, phase: "uploading" };
      publish(candidate);
      try {
        await io.upload(path, text);
        const latest = io.context();
        if (id !== generation) return;
        if (!latest.connected || !latest.idle || latest.machine !== context.machine) throw new Error("Connection or machine state changed during job preparation; choose the file again");
        publish({ ...candidate, phase: "ready" });
      } catch (error) {
        if (id === generation) publish({ ...candidate, phase: "failed", error: error instanceof Error ? error.message : String(error) });
        throw error;
      }
    },
    startCode(expectedId: number) {
      const context = io.context();
      if (!context.connected || !context.idle || !job || job.phase !== "ready" || job.id !== expectedId || job.machine !== context.machine) throw new Error("No matching prepared job; choose the file again");
      return `M32 "${job.path}"`;
    },
  };
}

export function hasRunnableJob(status: string, activeFile: string | null | undefined, preparedReady: boolean) {
  const normalized = status.toLowerCase().replace(/[\s_-]/g, "");
  return normalized === "idle" ? preparedReady : ["processing", "paused", "pausing", "resuming", "simulating", "changingtool"].includes(normalized) && !!activeFile;
}
