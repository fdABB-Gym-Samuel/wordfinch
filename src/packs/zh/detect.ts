const HAN = /\p{Script=Han}/gu;

/** Cheap check: does this text look like Chinese? (At least two Han characters.) */
export function detectZh(text: string): boolean {
  HAN.lastIndex = 0;
  let n = 0;
  while (HAN.exec(text)) if (++n >= 2) return true;
  return false;
}
