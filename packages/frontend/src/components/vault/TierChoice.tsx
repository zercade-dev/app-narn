/**
 * Whether the key of a row in the vault editor is a free-tier or a billed one,
 * and in a sentence what that depends on and what it means.
 */
import { useTranslation } from 'react-i18next';
import { freewayMayUse, type KeyTier } from '@zercade-dev/narn-shared';
import { keyFacts, type KeyFacts } from '../../lib/key-facts.js';
import { needsTier, tierOfRow, type VaultRow } from './vault-editor-rows.js';

const TIERS: readonly KeyTier[] = ['free', 'billed'];
const TIER_LABELS: Readonly<Record<KeyTier, string>> = { free: 'tierFree', billed: 'tierBilled' };

/** Where the keyboard goes in the choice of row `index`: to what is chosen, else to the first option. */
export function tierChoiceInput(index: number): HTMLElement | null {
  const name = `vault-editor-tier-${index}`;
  return (
    document.querySelector<HTMLElement>(`input[name="${name}"]:checked`) ??
    document.getElementById(`${name}-free`)
  );
}

/** The sentence that says when a key of this provider is billed. */
function billedWhenKey({ ask, base }: KeyFacts): string | undefined {
  if (ask === 'preset-billed') return 'billedWhen.account';
  return base && `billedWhen.${base}`;
}

/** The sentences below the choice, as text keys. */
function noteKeys(row: VaultRow, facts: KeyFacts, tier: KeyTier | undefined): string[] {
  if (row.remove) return [];
  const waitsForValue = !row.existing || row.replacing === true;
  const leftOut = !freewayMayUse(facts, tier);
  const notes: string[] = [];
  // Not where every key is billed: the next sentence says so, and answers the question.
  if (!waitsForValue && tier === undefined && facts.ask !== 'preset-billed') {
    notes.push('tierUnknown');
  }
  // A saved key with a mark needs no explanation, except where there is no
  // choice to see, or where "Billed" doesn't keep Freeway from using it.
  const settled = !waitsForValue && tier !== undefined && facts.ask !== 'from-key';
  const billedWhen = billedWhenKey(facts);
  if (billedWhen && (!settled || (tier === 'billed' && !leftOut))) notes.push(billedWhen);
  if (leftOut) notes.push('billedNotForFreeway');
  return notes;
}

interface TierChoiceProps {
  row: VaultRow;
  /** Position of the row in the editor. */
  index: number;
  loading: boolean;
  onChoose: (tier: KeyTier) => void;
}

export function TierChoice({ row, index, loading, onChoose }: Readonly<TierChoiceProps>) {
  const { t } = useTranslation('vault');
  const facts = keyFacts(row.key);
  const tier = tierOfRow(row);
  const isMissing = row.tierAsked === true && needsTier(row);
  const notes = noteKeys(row, facts, tier);
  const id = `vault-editor-tier-${index}`;
  const errorId = `vault-editor-tier-error-${index}`;
  const notesId = `vault-editor-tier-notes-${index}`;
  const describedBy = [isMissing && errorId, notes.length > 0 && notesId].filter(Boolean).join(' ');

  return (
    <div className="space-y-1">
      {facts.ask === 'from-key' ? (
        <p role="status" className="text-sm" data-testid={id}>
          {tier && t(TIER_LABELS[tier])}
        </p>
      ) : (
        <div
          role="radiogroup"
          aria-label={row.key ? t('tierLabel', { key: row.key }) : t('tierUnknown')}
          aria-required={facts.ask === 'required'}
          aria-invalid={isMissing || undefined}
          aria-describedby={describedBy || undefined}
          className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 text-sm"
          data-testid={id}
        >
          {TIERS.map((option) => (
            <label
              key={option}
              className="flex cursor-pointer items-center gap-2 has-disabled:cursor-not-allowed has-disabled:opacity-50"
            >
              <input
                type="radio"
                id={`${id}-${option}`}
                name={id}
                // Without the dark scheme an option nobody chose is a filled white
                // disc there, which looks chosen.
                className="size-4 accent-primary dark:scheme-dark"
                checked={tier === option}
                disabled={row.remove || loading}
                onChange={() => onChoose(option)}
              />
              {t(TIER_LABELS[option])}
            </label>
          ))}
        </div>
      )}
      {isMissing && (
        <p id={errorId} role="alert" className="text-xs text-destructive" data-testid={errorId}>
          {t('tierRequired')}
        </p>
      )}
      {notes.length > 0 && (
        <p id={notesId} className="text-xs text-muted-foreground">
          {notes.map((note) => t(note)).join(' ')}
        </p>
      )}
    </div>
  );
}
