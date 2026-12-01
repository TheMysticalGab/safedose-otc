// Barcode helpers: turn whatever the camera reads into the formats that the
// FDA and DailyMed lookups expect.

export type NormalizedBarcode = {
  /** Digits exactly as scanned. */
  raw: string;
  /** 12-digit UPC-A, if the code is a UPC (UPC-E is expanded to UPC-A). */
  upcA: string | null;
  /** 13-digit form (UPC-A with a leading 0). openFDA stores barcodes this way. */
  ean13: string | null;
  /** Possible hyphenated NDCs encoded in the barcode, most likely first. */
  ndcCandidates: string[];
};

/** Expand an 8-digit UPC-E code to its 12-digit UPC-A equivalent. */
export function expandUpcE(upcE: string): string | null {
  if (!/^[01]\d{7}$/.test(upcE)) return null;
  const ns = upcE[0];
  const d = upcE.slice(1, 7);
  const check = upcE[7];
  const last = d[5];
  let body: string;
  if (last === '0' || last === '1' || last === '2') {
    body = d[0] + d[1] + last + '0000' + d[2] + d[3] + d[4];
  } else if (last === '3') {
    body = d[0] + d[1] + d[2] + '00000' + d[3] + d[4];
  } else if (last === '4') {
    body = d[0] + d[1] + d[2] + d[3] + '00000' + d[4];
  } else {
    body = d[0] + d[1] + d[2] + d[3] + d[4] + '0000' + last;
  }
  return ns + body + check;
}

/**
 * Drug barcodes that start with "3" carry a 10-digit NDC in digits 2-11.
 * The 10 digits can be split as 4-4-2, 5-3-2 or 5-4-1, and DailyMed only
 * matches the hyphenated form, so return all three.
 */
export function ndcCandidatesFromUpcA(upcA: string): string[] {
  if (!/^3\d{11}$/.test(upcA)) return [];
  const n = upcA.slice(1, 11);
  return [
    `${n.slice(0, 5)}-${n.slice(5, 8)}-${n.slice(8)}`, // 5-3-2
    `${n.slice(0, 5)}-${n.slice(5, 9)}-${n.slice(9)}`, // 5-4-1
    `${n.slice(0, 4)}-${n.slice(4, 8)}-${n.slice(8)}`, // 4-4-2
  ];
}

export function normalizeBarcode(data: string): NormalizedBarcode {
  const raw = data.replace(/\D/g, '');
  let upcA: string | null = null;

  if (raw.length === 12) {
    upcA = raw;
  } else if (raw.length === 13 && raw.startsWith('0')) {
    // iOS often reports UPC-A codes as EAN-13 with a leading zero.
    upcA = raw.slice(1);
  } else if (raw.length === 8) {
    upcA = expandUpcE(raw);
  }

  const ean13 = upcA ? `0${upcA}` : raw.length === 13 ? raw : null;

  return {
    raw,
    upcA,
    ean13,
    ndcCandidates: upcA ? ndcCandidatesFromUpcA(upcA) : [],
  };
}
