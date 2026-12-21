// Pure TypeScript GS1 EAN-13 / EAN-8 / UPC-A & Code 128B bit-pattern encoder for crisp vector SVG labels.

const L_CODES = [
  "0001101", "0011001", "0010011", "0111101", "0100011",
  "0110001", "0101111", "0111011", "0110111", "0001011",
] as const;

const G_CODES = [
  "0100111", "0110011", "0011011", "0100001", "0011101",
  "0111001", "0000101", "0010001", "0001001", "0010111",
] as const;

const R_CODES = [
  "1110010", "1100110", "1101100", "1000010", "1011100",
  "1001110", "1010000", "1000100", "1001000", "1110100",
] as const;

const EAN13_PARITY = [
  "LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG",
  "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL",
] as const;

const CODE128_PATTERNS = [
  "11011001100", "11001101100", "11001100110", "10010011000", "10010001100", "10001001100", "10011001000", "10011000100",
  "10001100100", "11001001000", "11001000100", "11000100100", "10110011100", "10011011100", "10011001110", "10111001100",
  "10011101100", "10011100110", "11001110010", "11001011100", "11001001110", "11011100100", "11001110100", "11101101110",
  "11101001100", "11100101100", "11100100110", "11101100100", "11100110100", "11100110010", "11011011000", "11011000110",
  "11000110110", "10100011000", "10001011000", "10001000110", "10110001000", "10001101000", "10001100010", "11010001000",
  "11000101000", "11000100010", "10110111000", "10110001110", "10001101110", "10111011000", "10111000110", "10001110110",
  "11101110110", "11010001110", "11000101110", "11011101000", "11011100010", "11011101110", "11101011000", "11101000110",
  "11100010110", "11101101000", "11101100010", "11100011010", "11101111010", "11001000010", "11110001010", "10100110000",
  "10100001100", "10010110000", "10010000110", "10000101100", "10000100110", "10110010000", "10110000100", "10011010000",
  "10011000010", "10000110100", "10000110010", "11000010010", "11001010000", "11110111010", "11000010100", "10001111010",
  "10100111100", "10010111100", "10010011110", "10111100100", "10011110100", "10011110010", "11110100100", "11110010100",
  "11110010010", "11011011110", "11011110110", "11110110110", "10101111000", "10100011110", "10001011110", "10111101000",
  "10111100010", "11110101000", "11110100010", "10111011110", "10111101110", "11101011110", "11110101110", "11010000100",
  "11010010000", "11010011100",
] as const;

const CODE128_STOP = "1100011101011";

export function isValidGs1CheckDigit(code: string): boolean {
  if (!/^\d+$/.test(code) || (code.length !== 8 && code.length !== 12 && code.length !== 13)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < code.length - 1; i++) {
    const posFromRight = code.length - 1 - i;
    sum += Number(code[i]) * (posFromRight % 2 === 1 ? 3 : 1);
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(code[code.length - 1]);
}

export function detectBarcodeSource(rawCode: string): "internal" | "manufacturer" {
  const code = rawCode.trim();
  return /^2\d{12}$/.test(code) && isValidGs1CheckDigit(code) ? "internal" : "manufacturer";
}

export function encodeEan13Bits(code13: string): string {
  const first = Number(code13[0]);
  const parity = EAN13_PARITY[first]!;
  let bits = "101";
  for (let i = 1; i <= 6; i++) {
    const d = Number(code13[i]);
    bits += parity[i - 1] === "L" ? L_CODES[d] : G_CODES[d];
  }
  bits += "01010";
  for (let i = 7; i <= 12; i++) {
    bits += R_CODES[Number(code13[i])];
  }
  return `${bits}101`;
}

export function encodeEan8Bits(code8: string): string {
  let bits = "101";
  for (let i = 0; i < 4; i++) bits += L_CODES[Number(code8[i])];
  bits += "01010";
  for (let i = 4; i < 8; i++) bits += R_CODES[Number(code8[i])];
  return `${bits}101`;
}

export function encodeCode128BBits(text: string): string {
  const startCode = 104;
  let checksum = startCode;
  const parts: string[] = [CODE128_PATTERNS[startCode]];
  for (let i = 0; i < text.length; i++) {
    const charCode = text.charCodeAt(i);
    const val = charCode >= 32 && charCode <= 126 ? charCode - 32 : 0;
    checksum += val * (i + 1);
    parts.push(CODE128_PATTERNS[val]!);
  }
  parts.push(CODE128_PATTERNS[checksum % 103]!);
  parts.push(CODE128_STOP);
  return parts.join("");
}

export interface EncodedBarcode {
  bits: string;
  format: "ean13" | "ean8" | "code128";
  quietZone: number;
}

export function encodeBarcodeBits(rawCode: string): EncodedBarcode {
  const code = rawCode.trim();
  if (code.length === 13 && isValidGs1CheckDigit(code)) {
    return { bits: encodeEan13Bits(code), format: "ean13", quietZone: 9 };
  }
  if (code.length === 12 && isValidGs1CheckDigit(code)) {
    return { bits: encodeEan13Bits(`0${code}`), format: "ean13", quietZone: 9 };
  }
  if (code.length === 8 && isValidGs1CheckDigit(code)) {
    return { bits: encodeEan8Bits(code), format: "ean8", quietZone: 7 };
  }
  return { bits: encodeCode128BBits(code), format: "code128", quietZone: 10 };
}

/** Merge consecutive '1' bits into SVG rect runs for minimal crisp DOM nodes. */
export function bitsToBarRuns(bits: string): Array<{ x: number; w: number }> {
  const runs: Array<{ x: number; w: number }> = [];
  let start = -1;
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] === "1" && start === -1) {
      start = i;
    } else if (bits[i] === "0" && start !== -1) {
      runs.push({ x: start, w: i - start });
      start = -1;
    }
  }
  if (start !== -1) runs.push({ x: start, w: bits.length - start });
  return runs;
}
