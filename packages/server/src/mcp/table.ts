export interface Table {
  cols: string[];
  rows: unknown[][];
}

const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0);

/**
 * Items as rows under one list of column names, which takes an agent about half
 * the tokens of a list of objects. Columns without a value in any row are left
 * out unless `keep` names them; a missing value in a row becomes an empty text.
 */
export function table<T>(
  items: readonly T[],
  columns: Record<string, (item: T) => unknown>,
  keep: readonly string[] = [],
): Table {
  const filled = Object.entries(columns)
    .map(([name, read]) => ({ name, values: items.map(read) }))
    .filter(({ name, values }) => keep.includes(name) || !values.every(isEmpty));
  return {
    cols: filled.map(({ name }) => name),
    rows: items.map((_item, i) =>
      filled.map(({ values }) => (isEmpty(values[i]) ? '' : values[i])),
    ),
  };
}
