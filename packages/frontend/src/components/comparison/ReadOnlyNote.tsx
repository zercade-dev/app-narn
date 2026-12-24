import { ExpandableText } from '../review/review-shared.js';

/**
 * An entry's context or tone as plain text, for people who may read but not
 * change it. Shows nothing when it is empty.
 */
export function ReadOnlyNote({
  label,
  text,
  testId,
}: Readonly<{ label: string; text: string; testId: string }>) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return (
    <p className="mt-1 text-[11px] text-muted-foreground">
      <span className="font-medium">{label}</span> <ExpandableText text={trimmed} testId={testId} />
    </p>
  );
}
