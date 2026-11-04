# Known limitations

Preview is not a physical position or clearance check. Live source position is limited to the supported main file and can be unavailable during disconnect or when no usable offset exists. Large files may remain uploadable even when preview or source inspection is unavailable.

Intermittent reconnect and VFD communication failures require independent diagnosis. A successful reply can be empty and does not establish physical completion. Browser diagnostics and the optional command log have different scope.

The beta57 source baseline was tested and accepted by the operator for migration. Full CNC safety acceptance, comprehensive probing and recovery checks, and complete live job validation are separate tasks.
