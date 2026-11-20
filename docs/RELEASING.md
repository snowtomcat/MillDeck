# Releasing MillDeck

Beta58 is a local release candidate. Keep release outputs outside the tracked
source tree. Record the integrated baseline, exact candidate sources, tool
versions, build commands, binary and source checksums, and notice inventory.
Keep the DWCCNC ZIP layout and manifest version in sync with the root package.

Run the checks in [Testing](TESTING.md), verify the ZIP inventory, CRC and
sourcemaps, and rebuild from an extracted source snapshot. Record installer
and rollback results separately for standalone and SBC. Mock Lab checks do
not establish hardware acceptance. See [Installation](INSTALLATION.md).

## Candidate versioning

Assign a unique plugin version to every new candidate handed to an operator
for installation. Increment the prerelease number, for example
`0.1.58-beta.2` to `0.1.58-beta.3`. Keep the root package, plugin manifest,
installed version display and ZIP filename consistent. Editing source alone
does not require a version bump until another installable candidate is issued.
Never replace a previously issued ZIP with different bytes under the same
version. Preserve its checksum and record the source commit plus any local
changes used for the new candidate. A new version does not imply hardware
acceptance or approval for public distribution.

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

## Beta.4 acceptance boundaries

Record the source tree hash as well as HEAD: this candidate contains uncommitted
work. Preserve beta.1, beta.2 and beta.3 artifacts. The generic controller companion
is delivered separately for review and is not installed by the plugin ZIP.

Before hardware installation, review the custom handler backup, default-on policy,
M112 behavior, external VFD stop, fault-light output and Z holding-torque loss.
Accept controller startup/recovery actions separately. Do not describe M112 as a
restart or a certified emergency stop. Do not claim zero gantry skew or collision
protection. No real M112/M999 test was authorized as part of local preparation.

Synthetic Lab recovery, source-subset macro execution and mocked network tests
are separate from firmware parsing and physical acceptance. Existing licensing,
Corresponding Source and private upstream-security gates remain open.


## Beta.5 setup candidate

Beta.5 simplifies browser display controls and adds managed/custom companion setup.
Assign its own ZIP and checksum; keep beta.4 artifacts unchanged. Test installation
plans, backup failure, partial writes, session changes and rejected activation.
Companion files are separately downloadable and embedded for explicit wizard setup;
no controller file is installed automatically from the plugin ZIP.
Readback/configuration verification does not establish physical stop behavior.
Stationary spindle-off controller acceptance, light/VFD behavior and all previously
listed publication/security/source-delivery gates remain outstanding.


## Beta.6 explicit mode candidate

New binary and companion candidates use 0.1.58-beta.6. Protocol-v2 policy distinguishes
monitor, emergency and experimental; hide is browser presentation only. Test migration
from both v1 policies, no-command monitor behavior, every axis event, legacy reset
readback and rejection of reset under non-Experimental v2 policies. Preserve beta.5
artifacts. Physical acceptance and all prior public-release gates remain open.


### Beta7 driver settings candidate

The three large radio options are Off, Emergency stop (M112), and Individual
recovery (Experimental, without M112). Selection is not controller activation.
The dashboard display switch is browser-local; critical alerts and the Driver
Recovery button in the Machine tab remain available. Axis configuration is shown
only for Individual recovery; selecting it never enables reset without the saved
profile opt-in, valid bindings and existing admission checks.

Off disables built-in browser monitoring. It does not silently disable an
installed controller handler. Controller setup can restore a user-reviewed
previous driver-error.g from an explicit backup path: inspect contents, confirm,
back up the current handler, write and read back the previous one. No G-code is
sent. Policy/startup files remain; inspect any custom dependencies separately.
If no previous handler exists, removal needs a separately reviewed procedure;
this candidate never deletes a controller file. Native RRF reaction must not be
represented as guaranteed immediate paired-axis jog protection.

The companion handler and policy protocol remain v2, unchanged from beta6.
Existing beta5 installations must use the reviewed migration/setup workflow;
do not mix files by filename alone. Physical installation, stop, lighting and
recovery acceptance are outstanding. This is a local test candidate, not public
release approval.

## Beta.10 release candidate

The issued installer is DWCCNC-0.1.58-beta.10.zip. Its SHA-256 is
4c72f6b1d1d5d60286140f60ea2b0348291d9bd425f68d508f2f29bc22018ace.
The candidate was built from HEAD 4dc1745 with uncommitted changes. Retain the
96-file plugin input manifest, the original installer and the separate source
map archive. The manifest covers the plugin inputs, including the generated
renderer. Record the remaining build inputs for Corresponding Source delivery.

Compared with beta.9, beta.10 reduces vertical spacing in Recent Events and Pi
Health on the Machine tab. The change is in CSS. The beta.9 CNC layout and
Open MillDeck on startup preference are carried forward.

The offline rebuild used Node.js 24.22.1, the pinned DWC v3.7.0 checkout, the
locally installed viewer 3.7.0 and DWC_SOURCEMAP=hidden. Typecheck passed and
every installer ZIP entry matched the issued candidate byte for byte after
extraction. The outer ZIP checksum differed. Retain the issued ZIP for the
operator test and keep its version and checksum together.

Local Lab and Hosted Mock Lab both passed the Machine tab layout check at
1920x1080 and 1024x768, including access to the Pi power controls and the
Recent Events and Pi Health details. The browser runs recorded no external
requests or runtime exceptions. Record physical acceptance separately,
including standalone and SBC installation and rollback results for tested
setups.

The viewer 3.7.0 registry archive matches the DWC lockfile integrity value.
Its ES bundle matches the locally installed input, and MillDeck's renderer
retains the registry WASM payload unchanged. The registry archive and pinned
viewer source tree lack the original ISC notice and exact Cargo resolution.
The security review, remaining attribution and Corresponding Source gates
remain open.
