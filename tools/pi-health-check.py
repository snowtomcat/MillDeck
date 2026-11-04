#!/usr/bin/env python3
"""Private, observational Raspberry Pi / DSF support bundle. Standard library only."""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import tarfile
import tempfile
import time

SERVICES = ("duetcontrolserver", "duetwebserver", "duetpluginservice")
LIMIT = 2 * 1024 * 1024


def redact(text):
    text = re.sub(r"(?i)(\bSession\s+)[a-f0-9]{32}\b", r"\1[REDACTED]", text)
    text = re.sub(r"(?i)(Bearer\s+)\S+", r"\1[REDACTED]", text)
    return re.sub(r'''(?i)(\b(?:password|passwd|token|api[_-]?key|session[_-]?key|authorization)\b["']?\s*[:=]\s*)[^\s,;]+''',
                  r"\1[REDACTED]", text)


def run(argv, timeout=20):
    started = time.monotonic()
    result = {"command": argv, "status": "unavailable", "exit_code": None, "output": ""}
    if not shutil.which(argv[0]):
        result["output"] = "Command is not installed or not in PATH; nothing installed."
        return result
    # Commands have bounded record counts; file-backed output avoids RAM growth.
    with tempfile.TemporaryFile() as output:
        try:
            process = subprocess.Popen(argv, stdout=output, stderr=subprocess.STDOUT,
                                       stdin=subprocess.DEVNULL, start_new_session=True,
                                       env={**os.environ, "LC_ALL": "C", "SYSTEMD_COLORS": "0"})
            try:
                result["exit_code"] = process.wait(timeout=timeout)
                result["status"] = "ok" if process.returncode == 0 else "error"
            except subprocess.TimeoutExpired:
                import signal
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
                result["status"] = "timeout"
            output.seek(0)
            data = output.read(LIMIT + 1)
            result["truncated"] = len(data) > LIMIT
            result["output"] = redact(data[:LIMIT].decode("utf-8", "replace"))
        except OSError as exc:
            result["status"] = "error"
            result["output"] = str(exc)
    result["elapsed_seconds"] = round(time.monotonic() - started, 3)
    return result


def findings(results):
    notes = []
    for name, entry in results.items():
        if entry["status"] != "ok":
            notes.append(("UNKNOWN", name, "Check incomplete: " + entry["status"]))
        if entry.get("truncated"):
            notes.append(("UNKNOWN", name, "Output reached the size limit."))
        if "journal" in name and re.search(r"not seeing messages|insufficient permissions|permission denied", entry["output"], re.I):
            notes.append(("UNKNOWN", name, "Journal access is restricted; absence of errors is not conclusive."))
    for service in SERVICES:
        entry = results["service_" + service]
        fields = dict(re.findall(r"^([^=\n]+)=(.*)$", entry["output"], re.M))
        if entry["status"] == "ok":
            if fields.get("LoadState") != "loaded":
                notes.append(("WARN", service, "Service unit is not loaded."))
            elif fields.get("ActiveState") != "active":
                notes.append(("WARN", service, "Service is not active."))
            else:
                notes.append(("INFO", service, "Active at snapshot time; this does not establish historical uptime."))
            if fields.get("NRestarts", "0").isdigit() and int(fields.get("NRestarts", "0")):
                notes.append(("WARN", service, "Automatic restart count is nonzero."))
    throttle = results["pi_throttled"]
    match = re.search(r"throttled=0x([0-9a-fA-F]+)", throttle["output"])
    if throttle["status"] == "ok" and match:
        value = int(match[1], 16)
        if value:
            notes.append(("WARN", "power/thermal", f"Throttle flags 0x{value:x}; low bits indicate current flags, bits16+ historical flags."))
        else:
            notes.append(("INFO", "power/thermal", "No throttle flags reported at snapshot time."))
    http = results["http_localhost"]
    if http["status"] == "ok":
        match = re.search(r"code=(\d+)", http["output"])
        if not match or match[1] != "200":
            notes.append(("WARN", "HTTP", "Local DWC root did not return HTTP200; inspect redirect/auth configuration."))
    if re.search(r"(?:^|\s)cgroup_disable=memory(?:\s|$)", results["boot_cmdline"]["output"]):
        notes.append(("WARN", "cgroup", "Memory cgroup is disabled by boot command line; DSF memory protection may be unavailable."))
    temperature = re.search(r"temp=([0-9.]+)", results["pi_temperature"]["output"])
    if temperature and float(temperature[1]) >= 80:
        notes.append(("WARN", "temperature", "Pi temperature is at least 80 C."))
    memory = re.search(r"^Mem:\s+(\d+)\s+\d+\s+\d+\s+\d+\s+\d+\s+(\d+)", results["memory"]["output"], re.M)
    if memory and int(memory[2]) < max(256, int(memory[1]) // 10):
        notes.append(("WARN", "memory", "Available RAM is below 256 MiB or 10% of total."))
    for line in results["disk_space"]["output"].splitlines():
        fields = line.split()
        if len(fields) >= 6 and fields[4].endswith("%") and fields[4][:-1].isdigit() and int(fields[4][:-1]) >= 90:
            notes.append(("WARN", "storage", f"Filesystem usage is at least90% at {fields[5]}."))
    notes.append(("LIMIT", "scope", "No motion, spindle, macro, firmware, restore or physical safety validation. No overall healthy verdict."))
    return notes


def collect(hours):
    since = f"{hours} hours ago"
    commands = {
        "clock": ["timedatectl", "show", "-p", "Timezone", "-p", "NTPSynchronized"],
        "uptime": ["uptime"], "kernel": ["uname", "-a"],
        "os": ["cat", "/etc/os-release"],
        "boot_cmdline": ["cat", "/proc/cmdline"],
        "memory": ["free", "-m"], "cpu_sample": ["vmstat", "-t", "1", "4"],
        "pressure": ["head", "-n", "8", "/proc/pressure/cpu", "/proc/pressure/memory", "/proc/pressure/io"],
        "disk_space": ["df", "-h", "-P", "-l"], "disk_inodes": ["df", "-i", "-P", "-l"],
        "block_devices": ["lsblk", "-o", "NAME,TYPE,SIZE,FSTYPE,MOUNTPOINTS,RO,MODEL"],
        "mounts": ["findmnt", "-rn", "-o", "TARGET,FSTYPE,OPTIONS"],
        "cgroups": ["cat", "/proc/cgroups"],
        "failed_units": ["systemctl", "--failed", "--no-pager", "--plain"],
        "packages": ["dpkg-query", "-W", "duetsoftwareframework", "duetcontrolserver", "duetwebserver", "duetwebcontrol", "duetpluginservice", "duetpimanagementplugin", "reprapfirmware"],
        "dpkg_audit": ["dpkg", "--audit"],
        "processes": ["ps", "-eo", "pid,comm,pcpu,pmem", "--sort=-pcpu"],
        "interfaces": ["ip", "-s", "link"], "routes": ["ip", "route"],
        "tcp_connections": ["ss", "-tin", "( sport = :80 or sport = :443 )"],
        "tcp_counters": ["nstat", "-az"],
        "wifi_interfaces": ["iw", "dev"],
        "wifi_link": ["iw", "dev", "wlan0", "link"],
        "wifi_station": ["iw", "dev", "wlan0", "station", "dump"],
        "wifi_power_save": ["iw", "dev", "wlan0", "get", "power_save"],
        "network_devices": ["nmcli", "-t", "-f", "DEVICE,TYPE,STATE", "device"],
        "pi_throttled": ["vcgencmd", "get_throttled"],
        "pi_temperature": ["vcgencmd", "measure_temp"],
        "pi_eeprom_version": ["vcgencmd", "bootloader_version"],
        "http_localhost": ["curl", "--noproxy", "*", "--max-time", "3", "-sS", "-o", "/dev/null", "-w",
                           "code=%{http_code} connect=%{time_connect} first_byte=%{time_starttransfer} total=%{time_total}\n", "http://127.0.0.1/"],
        "journal_boots": ["journalctl", "--list-boots", "-n", "8", "--no-pager"],
        "kernel_journal": ["journalctl", "-k", "-b", "--since", since, "-n", "2500", "--no-pager", "-o", "short-iso-precise"],
        "warnings_journal": ["journalctl", "-b", "--since", since, "-p", "warning", "-n", "2000", "--no-pager", "-o", "short-iso-precise"],
    }
    for service in SERVICES:
        commands["service_" + service] = ["systemctl", "show", service, "-p", "Id", "-p", "LoadState", "-p", "ActiveState", "-p", "SubState", "-p", "NRestarts", "-p", "ExecMainStartTimestamp", "-p", "ExecMainStatus"]
    for service in (*SERVICES, "NetworkManager", "wpa_supplicant", "duet-rerun-config"):
        commands["journal_" + service] = ["journalctl", "-b", "-u", service, "--since", since, "-n", "3000", "--no-pager", "-o", "short-iso-precise"]
    results = {name: run(argv) for name, argv in commands.items()}
    # Read only selected non-secret DSF settings; never include full config or macros.
    settings = {}
    path = Path("/opt/dsf/conf/config.json")
    try:
        if path.stat().st_size > LIMIT:
            raise ValueError("Config exceeds size limit")
        config = json.loads(path.read_text())
        for key in ("AutoUpdateFirmware", "UpdateOnly", "BoardType"):
            if key in config and isinstance(config[key], (str, bool, int, float, type(None))):
                settings[key] = config[key]
        results["dsf_selected_settings"] = {"status": "ok", "output": json.dumps(settings), "command": ["read selected DSF settings"]}
    except (OSError, ValueError) as exc:
        results["dsf_selected_settings"] = {"status": "unavailable", "output": str(exc), "command": ["read selected DSF settings"]}
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hours", type=int, default=12, choices=range(1, 169), metavar="1..168")
    parser.add_argument("--output", type=Path, default=Path.home() / "dwccnc-health")
    args = parser.parse_args()
    if platform.system() != "Linux":
        parser.error("Run this collector on the Raspberry Pi Linux host, not Windows.")
    os.umask(0o077)
    args.output.mkdir(parents=True, exist_ok=True)
    if not args.output.is_dir():
        parser.error("Output parent is not a directory")
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    folder = Path(tempfile.mkdtemp(prefix="pi-health-" + stamp + "-", dir=args.output))
    started = dt.datetime.now(dt.timezone.utc).isoformat()
    print(f"Collecting private report in {folder}; no machine commands will be sent.", flush=True)
    results = collect(args.hours)
    notes = findings(results)
    (folder / "report.json").write_text(json.dumps({"started_utc": started, "finished_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "journal_scope": f"Current boot only, at most {args.hours} hours and per-command line/byte limits",
        "root": os.geteuid() == 0, "findings": notes, "checks": results}, indent=2), encoding="utf-8")
    lines = ["# Raspberry Pi / DWC / DSF health snapshot", "", f"Started UTC: {started}", "",
             "PRIVATE: contains machine/network details and journals. Redaction is best effort; review before sharing.",
             "Current boot only; missing tools/permissions and truncated output are not successful checks.", "",
             "## Findings", ""]
    lines += [f"- **{level} / {name}**: {message}" for level, name, message in notes]
    for name, entry in results.items():
        lines += ["", f"## {name} ({entry['status']})", "", "Command: " + json.dumps(entry["command"]), "", "```text", entry["output"].replace("```", "~~~"), "```"]
    (folder / "REPORT.md").write_text("\n".join(lines), encoding="utf-8")
    archive = folder.with_suffix(".tar.gz")
    with tarfile.open(archive, "w:gz") as bundle:
        bundle.add(folder, arcname=folder.name)
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    archive.with_name(archive.name + ".sha256").write_text(f"{digest}  {archive.name}\n", encoding="ascii")
    print(f"Report: {folder / 'REPORT.md'}\nArchive: {archive}\nSHA256: {digest}")
    print("Snapshot complete. No comprehensive safety/health certification; inspect UNKNOWN and WARN entries.")


if __name__ == "__main__":
    main()
