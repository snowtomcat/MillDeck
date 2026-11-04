# Development

See [Installation](INSTALLATION.md) for pinned setup and the package build. From the repository root, start the local simulated workflow with `npm run lab`. The script syncs the plugin into the upstream dev application. Use the local Lab URL printed by the script and leave controller connection controls untouched.

For a clean Hosted Mock Lab preview, run `npm run sync:lab`, then:

```powershell
node tools/build-hosted-lab.mjs
node tools/prepare-hosted-lab.mjs
node tools/serve-hosted-preview.mjs
```

The default workspace is `.lab/hosted`. Set `MILLDECK_LAB_WORKSPACE` to an alternate relative child of `.lab` when a fresh output is needed. Packaging requires a fresh output directory and validates the mock build proof. The preview binds to loopback. Verify CSP and the network guard before distributing assets.

Continuity uses an explicitly configured isolated prior workspace, its verified identity and an exact prior commit. Set `MILLDECK_LAB_PREVIOUS_WORKSPACE` and `MILLDECK_LAB_EXPECTED_IDENTITY`, then pass `--previous-commit=<sha>`. It reads only committed assets and does not publish anything.

See [Testing](TESTING.md) for verification and [the optional logger](../raspberry-pi-lab/README.md) for its service.
