; DWCCNC synthetic modal regression - BROWSER PREVIEW ONLY
; Not a machine program. Do not execute on a controller.
; Expected 20 x 20 square from (10,10) to (30,30), Z=-1.
G21
G90
G17
G0 X10 Y10 Z8
G1 Z-1 F300
G91
G1 X20 Y0 F600
G1 X0 Y20
G1 X-20 Y0
G1 X0 Y-20
G90
G0 Z8
G0 X0 Y0
M2
