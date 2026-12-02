# Known limitations

Preview is not a physical position or clearance check. Live source position is limited to the supported main file and can be unavailable during disconnect or when no usable offset exists. Large files may remain uploadable even when preview or source inspection is unavailable.

Intermittent reconnect and VFD communication failures require independent diagnosis. A successful reply can be empty and does not establish physical completion. Browser diagnostics and the optional command log have different scope.

Verify probing, driver recovery and live job tracking on your own machine. Their behavior depends on your firmware, installed macros and hardware configuration.
