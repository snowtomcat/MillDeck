export const MAX_VIEWER_BYTES = 20 * 1024 * 1024;

export function validateViewerFile(name: string, size: number): void {
  if (!/\.(g|gc|gco|gcode|nc|ngc|tap|txt)$/i.test(name)) throw new Error("Choose a G-code text file (.g, .gcode, .nc, .ngc, .tap or .txt).");
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_VIEWER_BYTES) throw new Error("Choose a non-empty file up to 20 MiB.");
}

export function validateViewerText(text: string): void {
  if (!text.trim() || text.includes("\0")) throw new Error("The file is empty or contains binary data.");
  if (new TextEncoder().encode(text).length > MAX_VIEWER_BYTES) throw new Error("The decoded file exceeds 20 MiB.");
  if (!/\b[GM]\d+/im.test(text)) throw new Error("No G-code commands were found in this file.");
}

// Fictional geometry for browser-only inspection. Never routed to sendCode.
export const CNC_VIEWER_DEMO = `; DWCCNC synthetic viewer demo - preview only
G21
G90
G17
G0 X0 Y0 Z8
M3 S12000
G0 X10 Y10
G1 Z-2 F300
G1 X110 Y10 F900
G1 X110 Y80
G1 X10 Y80
G1 X10 Y10
G0 Z8
G0 X80 Y45
G1 Z-2 F300
G2 X40 Y45 I-20 J0 F650
G2 X80 Y45 I20 J0
G0 Z8
G0 X20 Y20
G1 Z-1 F300
G1 X100 Y70 F1200
G0 Z8
M5
G0 X0 Y0
`;
