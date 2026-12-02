# MillDeck

![MillDeck walkthrough](docs/images/milldeck-02/walkthrough.gif)

MillDeck is a CNC plugin for Duet Web Control 3.7. I built it to check my coordinates, jog into position and preview a toolpath without jumping between screens.

Created by Snowtomcat (a.k.a. Kosmich on the Duet 3D forum)

- **CNC Control** puts work and machine coordinates, jog controls and the toolpath on one screen.
- **Job Control** shows the toolpath alongside the G-code monitor, which can follow the line reported by the controller.
- **Machine** shows recent events and configured utilities. You can bind configurable controls to the G-code commands or macros you already use.

## Compatibility

MillDeck 1.0.0 targets Duet Web Control and RepRapFirmware 3.7. SBC mode is recommended. The package can be installed by DWC in standalone mode on compatible boards. MillDeck's standalone operation still needs a hands-on check. Manual Driver Reset requires an SBC running Duet Software Framework. The optional Raspberry Pi logger is installed separately.

Start with the [installation guide](docs/INSTALLATION.md) and [configuration guide](docs/CONFIGURATION.md). Before running a job, verify machine motion, limits, clearance and macro bindings at the machine. See [Safety](docs/SAFETY.md) and [Known limitations](docs/KNOWN_LIMITATIONS.md).

[See more screenshots in the GitHub README](https://github.com/snowtomcat/MillDeck#readme).
