# Releasing MillDeck

Beta58 is a local release candidate. Keep release outputs outside the tracked
source tree. Record the integrated baseline, exact candidate sources, tool
versions, build commands, binary and source checksums, and notice inventory.
Keep the DWCCNC ZIP layout and manifest version in sync with the root package.

Run the checks in [Testing](TESTING.md), verify the ZIP inventory, CRC and
sourcemaps, and rebuild from an extracted source snapshot. Record installer
and rollback results separately for standalone and SBC. Mock Lab checks do
not establish hardware acceptance. See [Installation](INSTALLATION.md).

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

## Open publication gates

- Obtain the original ISC viewer copyright notice. Preserve its permission
  text and document MillDeck's four build-time adaptations.
- Confirm which Babylon.js NOTICE entries apply to the shipped bundle.
  The upstream NOTICE is retained verbatim as provenance.
- Preserve the Tween.js MIT copyright and permission text.
- Verify Rust/WASM source and build provenance, exact Cargo resolution and
  linked-code attribution, including the Rust runtime as applicable.
  The existing bytes are retained. The compile list does not establish
  the linked dependency list.
- Verify recipient access to complete Corresponding Source and applicable
  license material before distributing the installable ZIP.
- Resolve the outstanding security review and document separately authorized
  hardware acceptance before making corresponding release claims.
