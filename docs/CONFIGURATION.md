# Configuration

Open DWC Settings → CNC Control. Profile imports and patches enter a draft. Review the diff before Apply. Discard abandons the draft. Keep a private backup before changing bindings or settings. A full export can contain a logging key, endpoint and machine-specific mappings.

The [synthetic profile](local-machine-profile.example.json) illustrates the schema for offline review. It has no reviewed installation bindings and must not be used directly on hardware. Map axes, jog rates, probes, spindle feedback, outputs and macros against the actual firmware under an authorized commissioning procedure. Unavailable feedback is distinct from zero, stopped or healthy.

Shared driver events are a display mapping with validation. They do not replace the saved profile or establish physical position trust. Driver reset needs separate reviewed bindings and correlated firmware readback. See [Safety](SAFETY.md).
