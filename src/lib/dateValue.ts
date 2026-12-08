/** Accept Firestore timestamps and JSON dates without unchecked property access. */
export function toDateValue(value: unknown): Date {
  if (value instanceof Date) return value;
  if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    const result: unknown = value.toDate();
    return result instanceof Date ? result : new Date(NaN);
  }
  return typeof value === 'string' || typeof value === 'number' ? new Date(value) : new Date(NaN);
}
