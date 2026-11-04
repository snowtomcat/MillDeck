import manifest from "../plugin.json";
export const pluginVersion = manifest.version;
export const dwcVersion = window.DWC?.version ?? "UNKNOWN";
