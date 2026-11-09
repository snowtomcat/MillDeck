# MillDeck

**CNC Control for Duet Web Control**

MillDeck brings a CNC workspace to Duet Web Control 3.7 and RepRapFirmware. A full DRO sits alongside an integrated toolpath viewer, with a G-code monitor for following job execution.

![MillDeck CNC workspace running in Mock Lab](docs/images/cnc-workspace.jpg)

*Mock Lab with synthetic machine data.*

## At the machine

- **DRO and jogging.** Work and machine coordinates, work offsets, configurable jog steps, and rotary-axis readouts.
- **G-code and toolpaths.** Follow the reported execution position in the G-code monitor and integrated viewer, with job progress and controls close at hand.
- **Machine controls.** Profile-based spindle, coolant, lighting, probing, and macro bindings.
- **Diagnostics.** Browser event logs and an optional Raspberry Pi logging companion.

Configure the controls for your machine before using them. Profiles can be exported for backup.

## DRO and job monitoring

Read X/Y/Z/A work and machine coordinates together. The DRO keeps axis references and homing information visible while you set up the workpiece and jog the machine.

During a job, follow the controller-reported file position in the G-code monitor and toolpath viewer. The source view highlights the current line, supports search, and can follow execution as the file advances. The viewer provides the toolpath context.

![MillDeck G-code monitor and integrated viewer in the dark DWC interface](docs/images/job-monitoring.jpg)

*Mock Lab with synthetic G-code. Highlighted execution position is simulated.*

Execution tracking depends on the file-position data available from the controller. The interface identifies unavailable or last-known positions. See [Known limitations](docs/KNOWN_LIMITATIONS.md).

## Compatibility and beta status

| Item | Current target |
| --- | --- |
| Host interface | Duet Web Control 3.7.0 |
| Firmware | RepRapFirmware 3.7 |
| DWC plugin ID | `DWCCNC` |
| Release candidate | `0.1.58-beta.1` · RC2 |
| Controller connection | Standalone DWC or SBC/DSF |

Beta58 RC2 is undergoing operator testing on a CNC installation. Hardware acceptance is still in progress. Public release preparation also includes outstanding licensing, source-delivery, and security review work.

## Set up MillDeck

Start with [Installation](docs/INSTALLATION.md), then review [Configuration](docs/CONFIGURATION.md) and [Safety](docs/SAFETY.md).

For an existing `DWCCNC` installation, export your profile and keep a verified rollback package before upgrading. Check the loaded settings and detected driver assignments after installation.

[Known limitations](docs/KNOWN_LIMITATIONS.md) describes the current boundaries of preview, feedback, and machine acceptance.

## Try it in Mock Lab

Mock Lab uses synthetic machine state and simulated commands. Use it to explore the interface and check configuration flows before commissioning a machine.

See [Development](docs/DEVELOPMENT.md) for the pinned DWC setup and Local/Hosted Mock Lab workflows. [Testing](docs/TESTING.md) covers regression checks and packaging.

## Working on the code

MillDeck uses TypeScript and Vue 3 within DWC. Domain modules hold profile validation and action policies, while DWC adapters handle controller communication.

- [Architecture](docs/ARCHITECTURE.md)
- [Development](docs/DEVELOPMENT.md)
- [Testing](docs/TESTING.md)

## Safety

Review macro bindings, axis assignments, and feedback against the actual machine before using its controls. Verify homing and work offsets before starting a job.

Keep a hardware emergency stop available. Toolpath preview and a successful command reply do not establish safe clearance or completed physical movement.

Read [Safety](docs/SAFETY.md) before commissioning.

## License and third-party code

MillDeck source is licensed under [GPL-3.0-or-later](LICENSE). The bundled viewer and other third-party components have their own license terms and notices.

See [third-party notices](plugin/dwc/licenses/viewer-notices.txt) and [release preparation](docs/RELEASING.md) for source-delivery requirements and outstanding publication gates.
