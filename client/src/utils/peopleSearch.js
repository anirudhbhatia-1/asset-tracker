// Each word may match a different field. Callers choose which details are searchable.
export function createPeopleMatcher(query) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return () => true;
  const words = normalized.split(/\s+/);
  return (...fields) => {
    const text = fields.join(' ').toLowerCase();
    return words.every(word => text.includes(word));
  };
}
