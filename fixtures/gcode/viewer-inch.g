; DWCCNC synthetic units regression - BROWSER PREVIEW ONLY
; Not a machine program. Do not execute on a controller.
; Expected 25.4 x 25.4 mm square, corner (12.7,12.7), Z=-2.54 mm.
G20
G90
G17
G0 X0.5 Y0.5 Z0.25
G1 Z-0.1 F10
G1 X1.5 Y0.5 F20
G1 X1.5 Y1.5
G1 X0.5 Y1.5
G1 X0.5 Y0.5
G0 Z0.25
G21
G0 X0 Y0 Z8
M2
