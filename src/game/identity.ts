export function validDriverName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 24 && !!value.trim() && !/[\u0000-\u001f\u007f]/u.test(value);
}

export function validAvatar(value: unknown): value is string | undefined {
  if (value === undefined) return true;
  if (typeof value !== 'string' || value.length > 512 || !/^https:\/\//i.test(value) || /[\s\\]/u.test(value)) return false;
  const url = URL.canParse(value) ? new URL(value) : undefined;
  return !!url && url.protocol === 'https:' && !url.username && !url.password;
}
