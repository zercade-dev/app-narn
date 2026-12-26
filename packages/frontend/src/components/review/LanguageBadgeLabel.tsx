import { LANG_NAMES } from '@zercade-dev/narn-shared';
import { languageLabel } from '../../lib/language-name.js';

/** Language badge content: human name plus the language code in mono. */
export function LanguageBadgeLabel({ code }: Readonly<{ code: string }>) {
  if (!(code in LANG_NAMES)) return <span className="font-mono text-xs tracking-wide">{code}</span>;
  return (
    <>
      {languageLabel(code)} <span className="font-mono text-xs tracking-wide">({code})</span>
    </>
  );
}
