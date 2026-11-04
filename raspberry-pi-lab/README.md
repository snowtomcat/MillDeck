# Raspberry Pi lab command log

This optional companion service persists structured DWCCNC command records as
daily JSON Lines files. It does not import a Duet client, query DSF, open a
controller socket, or emulate motion hardware.

The default listener is `127.0.0.1:8091`. Keep that default when DWC is served
through the same Raspberry Pi and reverse-proxy the endpoint. For a deliberately
isolated LAN lab, set `DWCCNC_LOG_HOST=0.0.0.0`, restrict
`DWCCNC_ALLOWED_ORIGINS`, configure a long `DWCCNC_LOG_KEY`, and firewall the
port to the lab subnet.
The service refuses to bind beyond loopback unless `DWCCNC_LOG_KEY` is set.

## Local smoke test

```powershell
$env:DWCCNC_LOG_DIR = "$PWD/.tmp-dwccnc-logs"
node raspberry-pi-lab/server.mjs
```

Check `http://127.0.0.1:8091/healthz`. It reports
`"controllerConnection": false` explicitly.

## Raspberry Pi installation outline

1. Install Node.js 22 or newer on the isolated Pi.
2. Copy this repository to `/opt/dwccnc-lab`.
3. Copy `dwccnc-command-log.env.example` to
   `/etc/dwccnc-command-log.env`, edit permissions and values, and do not commit
   the real key.
4. Copy the service unit to `/etc/systemd/system/`, run `systemctl daemon-reload`,
   then enable and start `dwccnc-command-log.service`.
5. In DWC **Settings â†’ CNC Control**, set the endpoint and matching key, then
   enable persistence only after the health check succeeds.

With the default DSF base directory, logs are written to
`/opt/dsf/sd/logs/dwccnc/commands-YYYY-MM-DD.jsonl`, corresponding to
`0:/logs/dwccnc/` in the virtual SD layout. Retention removes only files whose
names match that daily command-log pattern.
