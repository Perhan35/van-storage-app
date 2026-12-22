// The number under a product's barcode, always written the same way, so the
// same product is found again whichever phone read it.

// Read by the camera. The shorter American UPC-E and the free-form codes of
// parcels are left out: they are too easily misread.
export const PRODUCT_CODE_TYPES = ["ean13", "ean8", "upc_a"] as const;

// Null when it isn't a product number, or was misread: the last digit checks
// the others.
export function normalizeBarcode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[\s-]/g, "");
  if (!/^(\d{8}|\d{12,13})$/.test(digits)) return null;
  // An American 12-digit code is a 13-digit one starting with 0. iPhones
  // already say it that way, Android doesn't.
  const code = digits.length === 12 ? `0${digits}` : digits;
  // Weights 3, 1, 3… from the right, the check digit left out.
  let sum = 0;
  for (let i = code.length - 2, weight = 3; i >= 0; i--, weight = 4 - weight) {
    sum += Number(code[i]) * weight;
  }
  if (/^0+$/.test(code) || (10 - (sum % 10)) % 10 !== Number(code[code.length - 1])) return null;
  return code;
}

// Numbers any shop may give to its own products (GS1 sets 0… and 2… aside for
// 8 digits, 02…, 04… and 2… for 13): Lidl and Norma sell different things
// under the same one. Takes a code from normalizeBarcode.
export function isStoreCode(code: string): boolean {
  return /^([02]\d{7}|(0[24]|2\d)\d{11})$/.test(code);
}
