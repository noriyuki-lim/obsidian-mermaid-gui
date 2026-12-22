/**
 * Helpers for UML objects (instances) in class diagrams.
 */

/**
 * Extract the attribute name from a class member text (visibility already
 * stripped). Supports the usual Mermaid styles:
 *   "kontostand : int"  -> "kontostand"
 *   "age: int"          -> "age"
 *   "int age"           -> "age"
 *   "List~int~ items"   -> "items"
 *   "name"              -> "name"
 * Returns null for methods and static (`$`) members.
 */
export const attributeName = (text: string): string | null => {
  const t = text.trim();
  if (!t || t.includes("(")) return null;
  if (t.endsWith("$")) return null;
  const clean = t.replace(/\*$/, "").trim();
  const colon = clean.indexOf(":");
  if (colon > 0) return clean.slice(0, colon).trim() || null;
  const tokens = clean.split(/\s+/);
  return tokens[tokens.length - 1] || null;
};

/** Initial `attribute = ` value lines for an object of a class with these members. */
export const objectValueLines = (members: ReadonlyArray<{ text: string; isMethod: boolean }>): string[] =>
  members
    .filter((m) => !m.isMethod)
    .map((m) => attributeName(m.text))
    .filter((n): n is string => n !== null)
    .map((n) => `${n} = `);
