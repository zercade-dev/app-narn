import { useTranslation } from 'react-i18next';
import { languageName } from '../../lib/log-presentation/registry.js';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';

interface LanguageChecksProps {
  /** Whose languages these are. There can be several people on the page. */
  readonly of: string;
  readonly languages: string[];
  readonly chosen: string[];
  readonly onChange: (chosen: string[]) => void;
  readonly disabled?: boolean;
}

/** The languages somebody may edit. */
export function LanguageChecks({
  of,
  languages,
  chosen,
  onChange,
  disabled = false,
}: LanguageChecksProps) {
  const { t } = useTranslation('collab');
  const hasAll = languages.every((language) => chosen.includes(language));
  return (
    <div className="flex flex-wrap gap-3">
      {languages.length > 1 && (
        <button
          type="button"
          className="text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline disabled:opacity-50"
          disabled={disabled}
          data-testid={`member-lang-select-all-${of}`}
          onClick={() => onChange(hasAll ? [] : languages)}
        >
          {hasAll ? t('sharing.unselectAllLanguages') : t('sharing.selectAllLanguages')}
        </button>
      )}
      {languages.map((language) => (
        <span key={language} className="inline-flex items-center gap-1.5">
          <Checkbox
            id={`member-lang-${of}-${language}`}
            checked={chosen.includes(language)}
            onCheckedChange={(checked) =>
              onChange(
                checked ? [...chosen, language] : chosen.filter((other) => other !== language),
              )
            }
            disabled={disabled}
            data-testid={`member-lang-checkbox-${of}-${language}`}
          />
          <Label htmlFor={`member-lang-${of}-${language}`} className="font-normal">
            {languageName(language)}
          </Label>
        </span>
      ))}
    </div>
  );
}
