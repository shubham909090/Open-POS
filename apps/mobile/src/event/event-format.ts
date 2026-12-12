const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "28 Nov 2026" in the phone's local time. */
export function formatEventDate(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** "3:29 PM" in the phone's local time. */
export function formatEventTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours % 12 === 0 ? 12 : hours % 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

export function eventDayKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function eventDayLabel(timestamp: number, now = Date.now()): string {
  const key = eventDayKey(timestamp);
  if (key === eventDayKey(now)) return "Today";
  if (key === eventDayKey(now - 86_400_000)) return "Yesterday";
  return formatEventDate(timestamp);
}

/** Plain rupee amount without the ₹ sign: 1,240 or 1,240.50 (Indian grouping). */
export function formatEventAmount(paise: number): string {
  const negative = paise < 0;
  const absolute = Math.abs(Math.round(paise));
  const rupees = Math.floor(absolute / 100);
  const fraction = absolute % 100;
  const digits = String(rupees);
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${lastThree}` : lastThree;
  return `${negative ? "-" : ""}${grouped}${fraction ? `.${String(fraction).padStart(2, "0")}` : ""}`;
}

/** Accepts "120", "120.5", "120.50". Returns null for anything else. */
export function parseEventPrice(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d{1,7}(?:\.\d{0,2})?$/.test(trimmed) && !/^\.\d{1,2}$/.test(trimmed)) return null;
  const paise = Math.round(Number(trimmed) * 100);
  return Number.isFinite(paise) ? paise : null;
}
