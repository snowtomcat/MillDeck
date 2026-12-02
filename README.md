# MillDeck

![Animated walkthrough of opening a G-code file, viewing its toolpath and switching between workspace tabs](docs/images/milldeck-02/walkthrough.gif)

MillDeck 1.0.0 is a CNC plugin for **Duet Web Control 3.7**. I built it because I wanted to check my coordinates, jog into position and see the toolpath before a cut without jumping between pages.

<details>
<summary>See the CNC Control tab</summary>

![CNC Control showing the toolpath, work and machine coordinates, and jog controls](docs/images/milldeck-02/cnc-workspace.png)

</details>

*Screenshots and walkthrough recorded on a development build.*

## From setup to cutting

While you’re setting up a job, you can see work and machine coordinates side by side, check which axes are homed and jog with the step size you need. If you have a rotary A axis, it gets its own readout.

Once the job is running, the G-code monitor can follow the line reported by the controller. You can search the file and jump back to the current line. The viewer gives that line some context by showing the toolpath next to it.

<details>
<summary>See the Job Control tab</summary>

![Job Control showing the G-code monitor beside the toolpath preview](docs/images/milldeck-02/job-control.png)

</details>

The **Machine** tab is where you can see recent events and monitor configured equipment. Spindle, coolant, work light and other controls depend on your machine profile. There’s also an [optional Raspberry Pi logger](raspberry-pi-lab/README.md) if you want to keep a separate command log.

<details>
<summary>See the Machine tab</summary>

![Machine tab showing utilities, temperatures, recent events and system health](docs/images/milldeck-02/machine.png)

</details>

## Set it up for your machine

Open **Settings → CNC Control** to set up your machine profile. Each configurable machine action can have its own G-code command or call a macro already on your controller. For example, you can bind Home XY to your homing macro, set up a separate probing routine or use the spindle commands your machine already expects. You can also choose which axes and controls to show.

Review your axis assignments, macro bindings and feedback in [Configuration](docs/CONFIGURATION.md) before using the controls.

<details>
<summary>See the settings screens</summary>

![General settings for the startup page, visible axes and display units](docs/images/milldeck-02/settings-general.png)

![Motion and Coordinates settings showing homing and work-zero bindings](docs/images/milldeck-02/settings-motion.png)

</details>

## Safety first

Use MillDeck at your own risk. Before running a job, verify that each axis moves in the expected direction, homing works, travel limits are set correctly, and the tool has clearance. Review and test your G-code bindings and macros under supervision. Keep an independent hardware emergency stop within reach.

The preview shows the programmed path. Check actual motion and clearance at the machine. Read [Safety](docs/SAFETY.md) and [Known limitations](docs/KNOWN_LIMITATIONS.md) before using machine controls.

## Try it before connecting a machine

[Mock Lab](docs/DEVELOPMENT.md#development) lets you explore the interface with simulated machine state and commands. It’s a good place to get familiar with the controls.

MillDeck targets **RepRapFirmware 3.7**. The plugin ID is `DWCCNC`.

While MillDeck supports Duet Web Control 3.7 in both SBC and standalone modes, Manual Driver Reset feature requires an SBC running Duet Software Framework and is unavailable in standalone mode, so I strongly recommend running DWC in **SBC mode** on a Duet 3 board paired with a Raspberry Pi, unless you need this to work. If you’re putting together a new setup, I’d go with a **Raspberry Pi 5 and an NVMe SSD** to speed up reads and writes for job files and logs. MillDeck’s Manual Driver Reset requires an SBC connection.

When you’re ready to install it, start with the [installation and rollback guide](docs/INSTALLATION.md). If you’re upgrading an existing `DWCCNC` installation, export your profile and keep a verified copy of the previous installer.

## Source and licenses

Want to build it locally? Start with [Development](docs/DEVELOPMENT.md) and [Testing](docs/TESTING.md).

MillDeck is licensed under [GPL-3.0-or-later](LICENSE). See the [third-party notices](plugin/dwc/licenses/viewer-notices.txt) for the bundled viewer and [Releasing](docs/RELEASING.md) for how the source package is put together.
