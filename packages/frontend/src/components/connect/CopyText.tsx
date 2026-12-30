import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface CopyTextProps {
  readonly text: string;
  /** Id of the text that says what this is. */
  readonly describedBy: string;
  readonly testId: string;
  readonly autoFocus?: boolean;
}

/** Something to paste elsewhere, with a button that copies it. */
export function CopyText({ text, describedBy, testId, autoFocus }: CopyTextProps) {
  const { t } = useTranslation('connect');
  const [result, setResult] = useState<'copied' | 'refused' | null>(null);
  const isCopied = result === 'copied';
  const shown = useRef<HTMLPreElement>(null);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setResult('copied');
    } catch {
      setResult('refused');
      getSelection()?.selectAllChildren(shown.current!);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-start gap-2 rounded-md border bg-muted/40 p-2">
        <pre
          ref={shown}
          className="min-w-0 flex-1 self-center font-mono text-xs break-words whitespace-pre-wrap select-all"
        >
          {text}
        </pre>
        <Button
          type="button"
          variant="outline"
          size="sm"
          autoFocus={autoFocus}
          aria-describedby={describedBy}
          onClick={() => void copy()}
          data-testid={testId}
        >
          {isCopied ? <Check /> : <Copy />}
          {isCopied ? t('copied') : t('copy')}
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
