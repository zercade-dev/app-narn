import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn, errorMessage } from '@/lib/utils';
import { apiRequest } from '../../hooks/use-api.js';
import { toast } from '../../lib/toast.js';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';

/** A live entry an orphan can be paired with, as the candidates route lists it. */
interface TargetCandidate {
  id: string;
  sourceText: string;
  textKey?: string;
  /** The live entry carrying the orphan's key, listed first. */
  suggested?: true;
}

/** Candidates listed at once; the search reaches the rest. */
const SHOWN_CANDIDATES = 50;

export interface OrphanTargetPickerProps {
  projectId: string;
  orphanId: string;
  /** The entry the orphan is paired with now, marked in the list. */
  currentTargetId?: string;
  /** The orphan has no target yet, so picking one is the pair's main action. */
  primary: boolean;
  disabled: boolean;
  onPick(targetId: string): void;
}

/**
 * The "change" control of a pair: a popover listing the live entries the
 * orphan could have become, most similar source text first and the entry with
 * the orphan's key on top, with a search box over their source texts and keys.
 */
export function OrphanTargetPicker({
  projectId,
  orphanId,
  currentTargetId,
  primary,
  disabled,
  onPick,
}: Readonly<OrphanTargetPickerProps>) {
  const { t } = useTranslation('orphans');
  const { t: tCommon } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const [candidates, setCandidates] = useState<TargetCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement | null>(null);
  // Bumped by every load and every close, so only the reply to the open popover is used.
  const loadSeq = useRef(0);

  // A reply that lands after the picker left its orphan is dropped, error included.
  useEffect(() => {
    const seq = loadSeq;
    return () => {
      seq.current += 1;
    };
  }, [orphanId, projectId]);

  const load = useCallback(async () => {
    loadSeq.current += 1;
    const seq = loadSeq.current;
    setLoading(true);
    setCandidates([]);
    try {
      const list = await apiRequest<TargetCandidate[]>(
        `/projects/${projectId}/orphans/candidates?orphanId=${encodeURIComponent(orphanId)}`,
      );
      if (seq !== loadSeq.current) return;
      setCandidates(list);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setOpen(false);
      toast.error(errorMessage(err, t('toast.candidatesError')));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [orphanId, projectId, t]);

  const onOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (next) {
        setQuery('');
        void load();
      } else {
        loadSeq.current += 1;
      }
    },
    [load],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching =
      q === ''
        ? candidates
        : candidates.filter(
            (c) =>
              c.sourceText.toLowerCase().includes(q) ||
              (c.textKey?.toLowerCase().includes(q) ?? false),
          );
    return matching.slice(0, SHOWN_CANDIDATES);
  }, [candidates, query]);

  const pick = (candidateId: string) => {
    onOpenChange(false);
    if (candidateId !== currentTargetId) onPick(candidateId);
  };

  let list: ReactNode;
  if (loading) {
    list = <p className="p-2 text-sm text-muted-foreground">{tCommon('loading')}</p>;
  } else if (shown.length === 0) {
    list = <p className="p-2 text-sm text-muted-foreground">{t('relink.noCandidates')}</p>;
  } else {
    list = shown.map((candidate) => {
      const current = candidate.id === currentTargetId;
      return (
        <button
          key={candidate.id}
          type="button"
          className={cn(
            'block w-full cursor-pointer p-2 text-left text-sm break-words hover:bg-muted focus-visible:bg-muted focus-visible:outline-none',
            current && 'bg-muted',
          )}
          aria-current={current ? 'true' : undefined}
          onClick={() => pick(candidate.id)}
        >
          {candidate.textKey !== undefined && candidate.textKey !== '' && (
            <span className="block truncate font-mono text-[11px] text-muted-foreground">
              {candidate.textKey}
            </span>
          )}
          <span data-content>{candidate.sourceText}</span>
          {candidate.suggested && (
            <Badge variant="secondary" className="ml-2" data-testid="relink-candidate-suggested">
              {t('relink.suggested')}
            </Badge>
          )}
        </button>
      );
    });
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            size={primary ? 'sm' : 'xs'}
            variant={primary ? 'default' : 'outline'}
            disabled={disabled}
            data-testid="orphan-change-target"
          />
        }
      >
        {t('detail.change')}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[28rem] max-w-[calc(100vw-2rem)] space-y-2 p-2"
        initialFocus={search}
      >
        <Input
          ref={search}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('relink.searchPlaceholder')}
          aria-label={t('relink.searchPlaceholder')}
        />
        <div
          className="max-h-80 divide-y divide-border overflow-y-auto rounded-md border border-border"
          data-testid="orphan-relink-candidates"
        >
          {list}
        </div>
      </PopoverContent>
    </Popover>
  );
}
