# Testing

After pinned setup and viewer generation, run `npm run test:plugin`, `npm run test:upstream-model`, `node --test tools/test-mock-network.mjs`, `npm run test:pi-lab`, `npm run test:pi-http` and `python -m unittest discover -s tools -p test_pi_health_check.py`. The Pi integration check uses loopback and temporary records. Run the upstream plugin typecheck and package build before release.

Verify parser inline comments, modal coordinates, finite geometry, UTF-8 source offsets and separate preview and upload limits. Viewer fixtures are for parsing only. Verify DRO invalidation per axis, zero markers after readback, rotary readouts and stable status-strip layout. Check successful and rejected commands, error feedback, reconnect, cancellation and delayed replies with mocked transport.

Inspect ZIP paths, manifest, CRC, classic-script syntax, notices and embedded source maps. Validate both Local and Hosted Lab separately. Record browser simulations, DWC replies and observations from supervised machine tests separately.
