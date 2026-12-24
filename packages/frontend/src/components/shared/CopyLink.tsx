import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy } from 'lucide-react';
import { formatNarnKey, type NarnKey } from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/**
 * The link of an access key, with a button that copies it. It can be selected by
 * hand, too, because some browsers inside other apps refuse to copy.
 */
export function CopyLink({ accessKey }: { readonly accessKey: NarnKey }) {
  const { t } = useTranslation('shared');
  const [copied, setCopied] = useState(false);
  const link = `${globalThis.location.origin}/shared#${formatNarnKey(accessKey)}`;

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Input
        readOnly
        value={link}
        aria-label={t('linkLabel')}
        className="font-mono text-xs"
        onFocus={(e) => e.target.select()}
        data-testid="access-link"
      />
      <Button type="button" variant="outline" onClick={() => void copy()} data-testid="copy-link">
        {copied ? <Check /> : <Copy />}
        {copied ? t('copied') : t('copyLink')}
      </Button>
    </div>
  );
}
