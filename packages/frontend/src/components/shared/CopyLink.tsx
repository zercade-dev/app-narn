import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy } from 'lucide-react';
import { formatNarnKey, type NarnKey } from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/**
 * The link of an access key, with a button that copies it. Some browsers inside other
 * apps refuse that, so then it is selected to be copied by hand.
 */
export function CopyLink({ accessKey }: { readonly accessKey: NarnKey }) {
  const { t } = useTranslation('shared');
  const [result, setResult] = useState<'copied' | 'refused' | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const isCopied = result === 'copied';
  const link = `${globalThis.location.origin}/shared#${formatNarnKey(accessKey)}`;

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(link);
      setResult('copied');
    } catch {
      setResult('refused');
      field.current?.focus();
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <Input
          ref={field}
          readOnly
          value={link}
          aria-label={t('linkLabel')}
          className="font-mono text-xs"
          onFocus={(e) => e.target.select()}
          data-testid="access-link"
        />
        <Button type="button" variant="outline" onClick={() => void copy()} data-testid="copy-link">
          {isCopied ? <Check /> : <Copy />}
          {isCopied ? t('copied') : t('copyLink')}
        </Button>
      </div>
      {result === 'refused' && (
        <p role="alert" className="text-xs text-destructive">
          {t('errors:copyRefused')}
        </p>
      )}
    </div>
  );
}
