# Architecture

`plugin/index.ts` registers the CNC route, layout, widgets and settings. Vue components render the operator UI and collect confirmation. Composables project the DWC Object Model and manage browser workflow state. Domain modules validate profiles, action policies, fault state and file inputs.

The DWC command adapter resolves configured bindings, checks current admission and dispatches through the DWC machine store. Some conditions are enforced in individual controls before dispatch. Job preparation uploads without starting the job. Job start verifies the selected file and preparation ticket. Driver reset obtains a fresh status snapshot and verifies correlated readback. Viewer and live source monitoring share a controller document cache with separate resource budgets.

The generated renderer and worker inspect G-code. Source offset and simulated preview are distinct from measured cutter position. Lab routes commands to a synthetic log. The optional Pi logger is a separate HTTP service with no controller client.
