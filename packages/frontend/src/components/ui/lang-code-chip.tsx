import { cn } from '@/lib/utils';

/**
 * A language code in capitals. CSS writes capitals by the rules of the closest
 * `lang`, and on a Turkish page "it" becomes "İT". A code is not a word of the
 * interface language, so it carries a `lang` of its own.
 */
export function LangCode({
  code,
  className,
}: Readonly<{ code: string; className?: string }>): React.JSX.Element {
  return (
    <span lang="en" className={cn('uppercase', className)}>
      {code}
    </span>
  );
}

/**
 * A language code rendered as the signature mono chip (machine text is
 * monospaced). Shared by the config and review surfaces, which previously each
 * defined an identical local copy.
 */
export function LangCodeChip({
  code,
  className,
}: Readonly<{ code: string; className?: string }>): React.JSX.Element {
  return (
    <LangCode
      code={code}
      className={cn('rounded bg-muted px-1.5 py-0.5 font-mono text-xs tracking-wide', className)}
    />
  );
}
