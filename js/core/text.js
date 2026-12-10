// Fills in the {words} in a message: t("{n} pages", { n: 3 }) gives "3 pages".
export function t(text, vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}
