# Releasing MillDeck

Keep release outputs outside the tracked source tree. Record the exact source
commit, build commands, tool versions, binary and source checksums, and notice
inventory. Keep the root package version, plugin manifest, installed version
display and ZIP filename in sync. Give every newly issued installer a unique
version and keep the original checksums.

Run [Testing](TESTING.md) and verify the ZIP inventory, CRC and sourcemaps.
Rebuild from an extracted source snapshot and compare the installer contents.
Record Mock Lab runs separately from supervised tests on a machine. For a
machine test, record the DWC and SBC setup, installation, profile
preservation and rollback. Follow the [installation and rollback guide](INSTALLATION.md).

Review the [controller companion](../plugin/controller/README.md) separately
from the plugin ZIP. Verify controller stop, external spindle and fault-light
behavior under the conditions described there. Before distribution, complete
the security review and verify that recipients can access the source and
applicable notices alongside the installer.

## Corresponding Source delivery

For online distribution under GPLv3 §6(d), provide equivalent access to the
exact Corresponding Source beside the binary at no additional charge. Include
clear directions and maintain access if source is hosted separately. Include
MillDeck source and license, build and installation scripts, manifests, locks,
interface inputs, renderer adaptation script, and the preferred form of the
included third-party code with its applicable notices.

Pin DWC v3.7.0 to `92bb294cf4cab136aac4196a952e5f3ba359ad74`. Pin the
viewer 3.7.0 to `ed61a69d8788c8bef789f8be769164ba3ee56154` and retain
its lockfile, registry integrity and reproducible build inputs. Retain
Babylon.js 9.29.0 and Tween.js 25.0.0 sources and applicable notices.
For WASM include the parser, exact dependency resolution, toolchain and
binding/optimization inputs. Verify retrieval and a clean build from the
delivered inputs. A repository archive alone does not establish completeness.

For the Duet3D Plugin Repository, attach Corresponding Source as a
tar.gz file. The catalog treats attached ZIPs as installers except for
archives whose name ends in -srcmap.zip. Keep the verified plugin ZIP and
SHA256SUMS.txt alongside the source.

## MillDeck 1.0.0

The release installer is DWCCNC-1.0.0.zip. Its SHA-256 is
8731ec3923f7a47f4d6cc225429bb4d432274f07df59b88b4d3e2e4374ad6925.
The installer was built from the extracted source archive of commit
c958266deb9de5f45bb576b6e0988eb17e29eaf8 using pinned DWC and viewer inputs.
The plugin typecheck, 151 Node tests, seven Python tests and the archive
checks passed. Keep the installer, its checksum and the separate source map
archive together in the build records.

The viewer registry archive matches the DWC lockfile integrity value.
MillDeck retains the registry WASM payload. Verify the original ISC copyright
and permission notice, the exact Cargo resolution and WASM build inputs,
and the notices that apply to the included code before distributing the kit.
