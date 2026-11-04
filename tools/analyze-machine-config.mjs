import { promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";

const repositoryRoot = path.resolve(import.meta.dirname, "..");
const configRoot = path.join(repositoryRoot, "local-machine-config");
const profilePath = path.join(configRoot, "machine-profile.json");
const reportPath = path.join(configRoot, "analysis-report.json");
const macrosRoot = path.join(configRoot, "macros");

async function walk(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(absolute));
    else files.push(absolute);
  }
  return files;
}

function localMacroPath(dwcPath, proposed = false) {
  const normalized = String(dwcPath).replace(/^0:\/macros\/?/i, "").replaceAll("/", path.sep);
  return proposed ? path.join(configRoot, "proposed", "macros", normalized) : path.join(macrosRoot, normalized);
}

function isInside(directory, candidate) {
  const relative = path.relative(path.resolve(directory), path.resolve(candidate));
  return relative !== "" && !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative);
}

function configuredBindings(profile) {
  const bindings = [];
  for (const [id, action] of Object.entries(profile.actions ?? {})) {
    if (action?.enabled && action.mode === "macro") bindings.push({ source: "machine-profile", binding: id, path: action.value });
  }
  for (const preset of profile.spindlePresets ?? []) {
    if (preset?.enabled && preset.mode === "macro") bindings.push({ source: "machine-profile", binding: `spindle.preset.${preset.id}`, path: preset.value });
  }
  if (profile.spindleOverride?.enabled && profile.spindleOverride.mode === "macro") {
    bindings.push({ source: "machine-profile", binding: "spindle.override", path: profile.spindleOverride.value });
  }
  return bindings;
}

async function checkBinding(binding) {
  const candidate = localMacroPath(binding.path);
  const proposedCandidate = localMacroPath(binding.path, true);
  const validPath = /^0:\/macros\/.+\.g$/i.test(String(binding.path)) && isInside(macrosRoot, candidate);
  let exists = false;
  let proposedOnly = false;
  if (validPath) {
    try { await fs.access(candidate); exists = true; } catch {
      try { await fs.access(proposedCandidate); exists = true; proposedOnly = true; } catch { /* reported below */ }
    }
  }
  return { ...binding, validPath, exists, proposedOnly };
}

async function latestBtnCmd(files) {
  const candidates = files.filter((file) => /^BtnCmdSettings_.*\.json$/i.test(path.basename(file))).sort((a, b) => path.basename(a).localeCompare(path.basename(b), undefined, { numeric: true }));
  const selected = candidates.at(-1);
  if (!selected) return null;
  const data = JSON.parse(await fs.readFile(selected, "utf8"));
  const buttons = Array.isArray(data.btns) ? data.btns : [];
  const macroButtons = buttons.filter((button) => String(button.btnType).toLowerCase() === "macro").map((button) => ({
    label: String(button.btnLabel ?? ""),
    action: String(button.btnActionData ?? ""),
    confirm: Boolean(button.btnReqConf),
    enabledWhileJob: Boolean(button.btnEnableWhileJob),
  }));
  const bindings = await Promise.all(macroButtons.map((button) => checkBinding({
    source: "BtnCmd",
    binding: button.label || "(unlabelled button)",
    path: `0:/macros/${button.action}`,
  })));
  return {
    file: path.relative(configRoot, selected).replaceAll(path.sep, "/"),
    version: String(data.btnCmdVersion ?? "unknown"),
    buttonCount: buttons.length,
    macroButtonCount: macroButtons.length,
    placeholderButtons: macroButtons.filter((button) => !button.action || /^MacroName\.g$/i.test(button.action)),
    bindings,
  };
}

async function main() {
  try { await fs.access(configRoot); } catch {
    throw new Error("local-machine-config/ is missing. Copy config.g and 0:/macros there first; no controller connection is attempted.");
  }

  let profile = {};
  try { profile = JSON.parse(await fs.readFile(profilePath, "utf8")); } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const files = await walk(configRoot);
  const macroFiles = files
    .filter((file) => file.toLowerCase().endsWith(".g") && file.startsWith(macrosRoot) && !file.includes(`${path.sep}proposed${path.sep}`))
    .map((file) => `0:/macros/${path.relative(macrosRoot, file).replaceAll(path.sep, "/")}`)
    .sort();

  const configFiles = files.filter((file) => /^config(?:-override)?\.g$/i.test(path.basename(file)) && !file.includes(`${path.sep}proposed${path.sep}`));
  const signalCounts = { probeDefinitions: 0, outputDefinitions: 0, spindleDefinitions: 0, modbusPortDefinitions: 0 };
  for (const file of configFiles) {
    const lines = (await fs.readFile(file, "utf8")).split(/\r?\n/).map((line) => line.replace(/;.*/, "").trim());
    signalCounts.probeDefinitions += lines.filter((line) => /^M558\b/i.test(line)).length;
    signalCounts.outputDefinitions += lines.filter((line) => /^M950\s+P/i.test(line)).length;
    signalCounts.spindleDefinitions += lines.filter((line) => /^M950\s+R|^M563\b/i.test(line)).length;
    signalCounts.modbusPortDefinitions += lines.filter((line) => /^M575\s+P2\b/i.test(line)).length;
  }

  const bindings = await Promise.all(configuredBindings(profile).map(checkBinding));
  const btnCmd = await latestBtnCmd(files);
  const warnings = [];
  if (configFiles.length === 0) warnings.push("No config.g or config-override.g copy was found.");
  if (!Object.keys(profile).length) warnings.push("machine-profile.json is missing.");
  if (signalCounts.modbusPortDefinitions > 1) warnings.push(`M575 P2 is defined ${signalCounts.modbusPortDefinitions} times; keep one definition.`);
  for (const binding of bindings.filter((item) => !item.exists)) warnings.push(`${binding.binding}: macro copy not found for ${binding.path}`);
  for (const binding of bindings.filter((item) => item.proposedOnly)) warnings.push(`${binding.binding}: ${binding.path} exists only in proposed/ and must be installed before machine use.`);
  for (const item of btnCmd?.placeholderButtons ?? []) warnings.push(`BtnCmd "${item.label}" still uses placeholder ${item.action || "(empty)"}.`);
  for (const item of btnCmd?.bindings.filter((binding) => !binding.exists && !/^0:\/macros\/MacroName\.g$/i.test(binding.path)) ?? []) warnings.push(`BtnCmd "${item.binding}": macro copy not found for ${item.path}`);
  const returnButton = btnCmd?.bindings.find((item) => /return.*0/i.test(item.binding));
  if (returnButton && /setz/i.test(returnButton.path)) warnings.push(`BtnCmd "${returnButton.binding}" appears to call a Z-zero macro instead of a return-to-zero macro.`);

  const report = {
    generatedAt: new Date().toISOString(),
    networkContactAttempted: false,
    configFiles: configFiles.map((file) => path.relative(configRoot, file).replaceAll(path.sep, "/")),
    macroFiles,
    configuredMacroBindings: bindings,
    btnCmd,
    signalCounts,
    warnings,
  };
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  process.stdout.write(`Wrote ${path.relative(repositoryRoot, reportPath)}\nMacros: ${macroFiles.length}; profile bindings: ${bindings.length}; BtnCmd: ${btnCmd?.file ?? "not found"}; warnings: ${warnings.length}\n`);
  if (bindings.some((item) => !item.exists)) process.exitCode = 2;
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
