export function validControlId(id: string): boolean {
  return /^c[1-9]\d{0,3}$/.test(id);
}

export function scriptData(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
