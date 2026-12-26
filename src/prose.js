// An operation consumes established text. Never normalize a caller's operand.
export function establishedProse(value) {
  if (typeof value !== 'string' || /[\r\uD800-\uDFFF]/u.test(value)) return false;
  if (!value) return true;
  if (value.startsWith('\n') || value.endsWith('\n')) return false;
  let common = value[0] === ' ' || value[0] === '\t';
  for (const line of value.split('\n')) {
    if (line && /^[ \t]+$/u.test(line)) return false;
    if (line && line[0] !== value[0]) common = false;
  }
  return !common;
}
