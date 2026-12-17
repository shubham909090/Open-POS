// All values are integer paise. Give food the balance so the preview and CSV agree to the paisa.
export function projectionSplit(total: number) {
  const alcohol = Number((BigInt(total) * 2n + 2n) / 5n);
  return { alcohol, food: total - alcohol };
}

export function projectionTarget(base: number, direction: "increase" | "decrease", unit: "percent" | "rupees", value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value) || !Number.isSafeInteger(base) || base <= 0) return null;
  const [whole = "", fraction = ""] = value.split(".");
  const hundredths = BigInt(whole + fraction.padEnd(2, "0"));
  const delta = unit === "percent" ? (BigInt(base) * hundredths + 5000n) / 10000n : hundredths;
  const target = BigInt(base) + (direction === "increase" ? delta : -delta);
  if (delta === 0n || target < 0n || target > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(target);
}
