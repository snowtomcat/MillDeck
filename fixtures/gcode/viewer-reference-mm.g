; DWCCNC synthetic visual reference - BROWSER PREVIEW ONLY
; Not a machine program. Do not execute on a controller.
; Absolute millimetres, XY plane, incremental I/J arc centres.
G21
G90
G17
G0 X0 Y0 Z8
; A: closed 100 x 70 rectangle at Z=-2
G0 X10 Y10
G1 Z-2 F300
G1 X110 Y10 F900
G1 X110 Y80
G1 X10 Y80
G1 X10 Y10
G0 Z8
; B: clockwise circle, centre (60,45), radius 20, Z=-2
G0 X80 Y45
G1 Z-2 F300
G2 X40 Y45 I-20 J0 F650
G2 X80 Y45 I20 J0
G0 Z8
; C: counterclockwise circle, centre (60,45), radius 10, Z=-1
G0 X70 Y45
G1 Z-1 F300
G3 X50 Y45 I-10 J0 F500
G3 X70 Y45 I10 J0
G0 Z8
; D: ramp from (20,20,-1) to (100,70,-4)
G0 X20 Y20
G1 Z-1 F300
G1 X100 Y70 Z-4 F1200
G0 Z8
G0 X0 Y0
M2
