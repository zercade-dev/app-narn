/**
 * FreewayPanel — Global Config section for NARN Freeway: a checklist of the
 * bundled free-tier providers (which key each one uses, or why it is left out,
 * see {@link FreewayKeyLine}) plus a live status table of every snapshot bucket
 * (state, remaining quota, next reset, observed pass rate).
 *
 * Collapsed by default (it otherwise dominates the Global Config page) and
 * fetches `GET /api/freeway/status` (read-only, session-aware — a locked
 * vault simply reports every bucket 'uncredentialed') only after the first
 * expand; collapsing again keeps the already-loaded data.
 */
import { Checkbox } from '@/components/ui/checkbox';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, RotateCcw } from 'lucide-react';
import type { FreewayStatusProvider, ModuleInstance } from '@zercade-dev/narn-shared';
import { apiRequest, ApiError } from '../../hooks/use-api.js';
import { useAsyncData } from '../../hooks/use-async-data.js';
import { useFreewayFocus } from '../../hooks/use-freeway-focus.js';
import { outdateLinkedKeys, useModuleNamesStore } from '../../stores/module-names-store.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { markFirstForFreeway, mayMeetUnmarked, type FreewaySetup } from '../../lib/mark-first.js';
import { providerName } from '../../lib/simple-provider.js';
import { FreewayKeyLine } from './FreewayKeyLine.js';
import { relativeTime } from '@/lib/utils';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table';

/** Sentinel `Select` value that clears a provider's `freewayInstanceOverrides`
 * entry (automatic candidate resolution). Instance ids always contain a `:`
 * (`<base>:<slug>`), so this bare word can never collide with a real one. */
const AUTOMATIC_OVERRIDE_VALUE = 'automatic';

/** Sentinel `Select` value that excludes a provider from Freeway's automatic
 * pool entirely (`WorkspaceSettings.freewayDisabledProviders`). Same
 * bare-word reasoning as {@link AUTOMATIC_OVERRIDE_VALUE} — instance ids
 * always contain a `:`. */
const DISABLED_OVERRIDE_VALUE = 'disabled';

/**
 * Load state for `freewayInstanceOverrides`. Three states, not two: `{}` is a
 * legitimate loaded value (no provider has an override) and must stay
 * distinguishable from "the GET hasn't succeeded yet" — collapsing them would
 * let a silent load failure masquerade as an empty map, and the first edit made
 * against that empty map would overwrite every other provider's real override.
 */
type OverridesLoadState = 'loading' | 'loaded' | 'failed';

type FreewayBucketState = 'ready' | 'cooling' | 'exhausted' | 'disabled' | 'uncredentialed';

interface FreewayStatusBucket {
  bucketKey: string;
  providerKey: string;
  moduleId: string;
  modelId: string;
  qualityTier: 1 | 2 | 3 | 4;
  remainingRequests: number;
  remainingChars?: number;
  nextResetAt: number;
  state: FreewayBucketState;
  disabledReason?: string;
  gatePassByLanguage?: Record<string, number>;
  /** Set when this bucket shares a day-scale pool with sibling buckets; equals providerKey. */
  poolKey?: string;
  /** Rounded informational scores; each is absent when it has not been measured. */
  translationScore?: number;
  speedScore?: number;
  overallScore?: number;
  tooSlow?: true;
}

type FreewayPriority = 'quality' | 'balanced' | 'speed';

const FREEWAY_PRIORITIES: readonly FreewayPriority[] = ['quality', 'balanced', 'speed'];

interface FreewayStatusResponse {
  providers: FreewayStatusProvider[];
  buckets: FreewayStatusBucket[];
  generatedAt: number;
}

const EMPTY_STATUS: FreewayStatusResponse = {
  providers: [],
  buckets: [],
  generatedAt: 0,
};

/** Formats a bucket's (or a pool's) day-scale remaining allowance the same way for both. */
function formatRemaining(
  bucket: Pick<FreewayStatusBucket, 'remainingChars' | 'remainingRequests'>,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  return bucket.remainingChars !== undefined
    ? t('freeway.remainingChars', { count: bucket.remainingChars })
    : t('freeway.remainingRequests', { count: bucket.remainingRequests });
}

const STATE_BADGE_VARIANT: Record<
  FreewayBucketState,
  'default' | 'secondary' | 'outline' | 'destructive'
> = {
  ready: 'default',
  cooling: 'secondary',
  exhausted: 'destructive',
  disabled: 'outline',
  uncredentialed: 'outline',
};

/** One status-table row: either a standalone bucket, or a pool header plus its member buckets. */
type StatusRowItem =
  | { kind: 'bucket'; bucket: FreewayStatusBucket }
  | { kind: 'pool'; poolKey: string; members: FreewayStatusBucket[] };

/**
 * Groups buckets sharing a `poolKey` (a day-scale allowance actually shared
 * across several models, e.g. OpenRouter's free tier) into one row, so the
 * panel doesn't render the same day allowance three times over and imply
 * 3x the real headroom. First-seen order: a pool's row lands at the position of its
 * FIRST member bucket, and every later bucket sharing that poolKey folds
 * into the existing group rather than starting a new row. Buckets with no
 * `poolKey` render exactly as a standalone row, unchanged.
 *
 * A `poolKey` that (in this status snapshot) has only ever gathered ONE
 * member never gets a header: "pool" is a claim about sharing, and a header
 * row over a single model reads as implying pooling that isn't observably
 * happening, plus it costs an extra row for no information. Such an item is
 * demoted back to a plain `bucket` row before returning.
 */
function groupStatusRows(buckets: readonly FreewayStatusBucket[]): StatusRowItem[] {
  const items: StatusRowItem[] = [];
  const poolIndex = new Map<string, number>();
  for (const bucket of buckets) {
    if (bucket.poolKey === undefined) {
      items.push({ kind: 'bucket', bucket });
      continue;
    }
    const existingIndex = poolIndex.get(bucket.poolKey);
    if (existingIndex === undefined) {
      poolIndex.set(bucket.poolKey, items.length);
      items.push({ kind: 'pool', poolKey: bucket.poolKey, members: [bucket] });
    } else {
      const item = items[existingIndex];
      if (item.kind === 'pool') item.members.push(bucket);
    }
  }
  return items.map((item) =>
    item.kind === 'pool' && item.members.length === 1
      ? { kind: 'bucket', bucket: item.members[0] }
      : item,
  );
}

/** The N languages with the lowest observed LQA-gate pass rate, lowest first. */
function worstPassRates(
  byLanguage: Record<string, number> | undefined,
  count: number,
): Array<[string, number]> {
  if (!byLanguage) return [];
  return Object.entries(byLanguage)
    .sort((a, b) => a[1] - b[1])
    .slice(0, count);
}

/**
 * A 'disabled' bucket's badge says why. What the provider's row above explains in
 * a sentence is just "Left out" here.
 */
function bucketStateLabel(
  bucket: Pick<FreewayStatusBucket, 'state' | 'disabledReason'>,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (bucket.state !== 'disabled') return t(`freeway.state.${bucket.state}`);
  switch (bucket.disabledReason) {
    case 'off':
    case 'instance-off':
      return t('freeway.state.disabled');
    case 'freeway-disabled':
      return t('freeway.state.freewayDisabled');
    case 'rejected':
      return t('freeway.state.badCredentials');
    default:
      return t('freeway.state.leftOut');
  }
}

/** A 0-100 score, or "Not measured" — an absent score is never shown as a number. */
function ScoreCell({
  kind,
  bucket,
  value,
  t,
  children,
}: {
  kind: 'translation' | 'speed' | 'overall';
  bucket: FreewayStatusBucket;
  value: number | undefined;
  t: (key: string, options?: Record<string, unknown>) => string;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <TableCell>
      <span
        className={value === undefined ? 'text-xs text-muted-foreground' : undefined}
        data-testid={`freeway-${kind}-score-${bucket.bucketKey}`}
      >
        {value === undefined ? t('freeway.notMeasured') : value}
      </span>
      {children}
    </TableCell>
  );
}

/**
 * One status-table row for a single bucket. `showRemaining` is false for a
 * pool's member rows — their shared day allowance is already shown once on
 * the pool header row above them, so repeating it per model would recreate
 * the "3x the real headroom" illusion this grouping exists to kill.
 */
function BucketRow({
  bucket,
  showRemaining,
  t,
}: {
  bucket: FreewayStatusBucket;
  showRemaining: boolean;
  t: (key: string, options?: Record<string, unknown>) => string;
}): React.JSX.Element {
  return (
    <TableRow data-testid={`freeway-bucket-row-${bucket.bucketKey}`}>
      <TableCell>
        <div className="font-mono text-xs">{bucket.modelId}</div>
        <div className="text-xs text-muted-foreground">{providerName(bucket.providerKey)}</div>
      </TableCell>
      <TableCell>
        <Badge
          variant={STATE_BADGE_VARIANT[bucket.state]}
          data-testid={`freeway-state-${bucket.bucketKey}`}
        >
          {bucketStateLabel(bucket, t)}
        </Badge>
      </TableCell>
      {showRemaining ? (
        <TableCell data-testid={`freeway-remaining-${bucket.bucketKey}`}>
          {formatRemaining(bucket, t)}
        </TableCell>
      ) : (
        // Suppressed for a pool member: the shared allowance already shows
        // once on the pool header row above. An em dash (not a blank cell)
        // marks that as intentional rather than a missing value.
        <TableCell
          className="text-muted-foreground"
          data-testid={`freeway-remaining-suppressed-${bucket.bucketKey}`}
        >
          —
        </TableCell>
      )}
      <TableCell data-testid={`freeway-next-reset-${bucket.bucketKey}`}>
        {new Date(bucket.nextResetAt).toLocaleString()}
      </TableCell>
      <ScoreCell kind="translation" bucket={bucket} value={bucket.translationScore} t={t} />
      <ScoreCell kind="speed" bucket={bucket} value={bucket.speedScore} t={t}>
        {bucket.tooSlow && (
          <Badge variant="destructive" data-testid={`freeway-too-slow-${bucket.bucketKey}`}>
            {t('freeway.tooSlow')}
          </Badge>
        )}
      </ScoreCell>
      <ScoreCell kind="overall" bucket={bucket} value={bucket.overallScore} t={t} />
      <TableCell data-testid={`freeway-pass-rate-${bucket.bucketKey}`}>
        {worstPassRates(bucket.gatePassByLanguage, 2)
          .map(([language, rate]) =>
            t('freeway.passRateEntry', { language, rate: Math.round(rate * 100) }),
          )
          .join(' · ')}
      </TableCell>
    </TableRow>
  );
}

export function FreewayPanel({
  refreshTrigger = 0,
  instanceableProviders = [],
  onAddInstance,
  onEnableModule,
  toggleRef,
}: Readonly<{
  refreshTrigger?: number;
  instanceableProviders?: readonly string[];
  onAddInstance?: (providerId: string, trigger: HTMLButtonElement) => void;
  /** Absent until the list of modules is there. The caller refreshes the panel afterwards. */
  onEnableModule?: (moduleId: string) => Promise<void>;
  toggleRef?: React.RefObject<HTMLButtonElement | null>;
}> = {}): React.JSX.Element {
  const { t } = useTranslation('config');
  const [open, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const ownToggleRef = useRef<HTMLButtonElement>(null);
  const headingRef = toggleRef ?? ownToggleRef;
  const requested = useFreewayFocus(headingRef);
  // Whoever was sent here wants to see what is inside.
  if (requested && !open) {
    setOpen(true);
    setHasOpened(true);
  }
  const vaultUnlocked = useVaultStore((s) => s.unlocked);
  const credentialVersion = useVaultStore((s) => s.credentialVersion);
  // The vault dialog gives Freeway a key of its own, or takes it away.
  const freewayKeyVersion = useModuleNamesStore((s) => s.freewayKeyVersion);
  const cloud = useVaultStore((s) => s.cloudManaged || s.setupRequired === true);

  // The status that couldn't be read again. Whatever it says about a key may be
  // wrong by now. An answer is a new object, so it is never this one.
  const [staleStatus, setStaleStatus] = useState<FreewayStatusResponse | null>(null);
  const {
    data: status,
    loading,
    reload,
  } = useAsyncData<FreewayStatusResponse>(
    (signal) =>
      hasOpened
        ? apiRequest<Partial<FreewayStatusResponse>>('/freeway/status', { signal }).then((res) => ({
            providers: res.providers ?? [],
            buckets: res.buckets ?? [],
            generatedAt: res.generatedAt ?? 0,
          }))
        : Promise.resolve(EMPTY_STATUS),
    [hasOpened, refreshTrigger, credentialVersion, vaultUnlocked, freewayKeyVersion],
    {
      initial: EMPTY_STATUS,
      onError: (err) => {
        setStaleStatus(status);
        toast.error(t('freeway.loadFailed', { message: (err as Error).message }));
      },
    },
  );

  const statusRows = groupStatusRows(status.buckets);

  // Module instances (for the per-provider "which instance serves this"
  // picker) and the persisted overrides map are loaded when the panel opens.
  // Reload the instances when Config reports a module-list change so a newly
  // added instance is immediately available in the picker.
  const { data: instances } = useAsyncData<ModuleInstance[]>(
    (signal) =>
      hasOpened
        ? apiRequest<{ instances?: ModuleInstance[] }>('/global-config/instances', {
            signal,
          }).then((res) => res.instances ?? [])
        : Promise.resolve([]),
    [hasOpened, refreshTrigger, freewayKeyVersion],
    {
      initial: [],
      // Without this, a failure here silently empties the instance list —
      // the per-provider selector just disappears with no explanation,
      // unlike every other Freeway-panel load (status, overrides) which
      // toasts. `[]` on failure still degrades safely (no selector, no crash),
      // this just tells the user why.
      onError: (err) =>
        toast.error(t('freeway.instancesLoadFailed', { message: (err as Error).message })),
    },
  );

  // Credential-mark ids currently being cleared, so their "Try again" button can
  // be disabled for the duration of the request — otherwise a double click could
  // fire the clear POST twice.
  const [retryingCredentialMarkIds, setRetryingCredentialMarkIds] = useState<Set<string>>(
    new Set(),
  );

  const handleCredentialMarkRetry = (moduleId: string) => {
    if (retryingCredentialMarkIds.has(moduleId)) return;
    setRetryingCredentialMarkIds((prev) => new Set(prev).add(moduleId));
    apiRequest(`/freeway/credential-marks/${encodeURIComponent(moduleId)}/clear`, {
      method: 'POST',
    })
      .then(() => reload())
      .catch((err) => {
        const code =
          err instanceof ApiError ? (err.data as { error?: string } | undefined)?.error : undefined;
        toast.error(
          code === 'not-freeway-candidate'
            ? t('freeway.credentialMarkErrorNotCandidate')
            : t('freeway.credentialMarkClearFailed', { message: (err as Error).message }),
        );
      })
      .finally(() => {
        setRetryingCredentialMarkIds((prev) => {
          const next = new Set(prev);
          next.delete(moduleId);
          return next;
        });
      });
  };

  const [enablingModuleId, setEnablingModuleId] = useState<string | null>(null);
  const handleEnable = async (moduleId: string) => {
    if (!onEnableModule || enablingModuleId !== null) return;
    setEnablingModuleId(moduleId);
    try {
      await onEnableModule(moduleId);
    } finally {
      setEnablingModuleId(null);
    }
  };

  const [alwaysContinue, setAlwaysContinue] = useState(false);
  const [priority, setPriority] = useState<FreewayPriority>('balanced');
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [disabledProviders, setDisabledProviders] = useState<Set<string>>(new Set());
  const [overridesState, setOverridesState] = useState<OverridesLoadState>('loading');
  // Serializes writes to /global-config/settings: each write's PUT is chained behind
  // the previous one's completion (not just its optimistic local-state update), so two
  // rapid provider changes can never have their network requests land out of order —
  // a reordered arrival would let an earlier choice for a provider win over a later one.
  // Every read is chained as well, and nothing can be changed until the last one is
  // done: its answer would take the change back on the screen.
  const settingsChainRef = useRef<Promise<void>>(Promise.resolve());
  const [pendingReads, setPendingReads] = useState(0);
  const [pendingWrites, setPendingWrites] = useState(0);
  const canChange = overridesState === 'loaded' && pendingReads === 0;
  /** By provider, the choice made last. An earlier one that is still being checked is void. */
  const lastChoiceRef = useRef(new Map<string, symbol>());

  const showChoices = useCallback((choices: Record<string, string>) => {
    setOverrides(choices);
    // The guide goes by them too.
    useModuleNamesStore.setState({ freewayChoices: choices });
  }, []);

  /** Says whether they could be read. */
  const loadOverrides = useCallback((): Promise<boolean> => {
    return apiRequest<{
      freewayInstanceOverrides?: Record<string, string>;
      freewayDisabledProviders?: string[];
      freewayAlwaysContinueBelowTarget?: boolean;
      freewayPriority?: FreewayPriority;
    }>('/global-config/settings')
      .then((res) => {
        setPriority(res.freewayPriority ?? 'balanced');
        setAlwaysContinue(res.freewayAlwaysContinueBelowTarget ?? false);
        showChoices(res.freewayInstanceOverrides ?? {});
        setDisabledProviders(new Set(res.freewayDisabledProviders ?? []));
        setOverridesState('loaded');
        return true;
      })
      .catch((err) => {
        setOverridesState('failed');
        // What the guide knows may be a choice that wasn't saved.
        outdateLinkedKeys();
        toast.error(t('freeway.instanceOverridesLoadFailed', { message: (err as Error).message }));
        return false;
      });
  }, [t, showChoices]);

  const queueRead = useCallback(
    ({ thenStatus = false } = {}) => {
      setPendingReads((n) => n + 1);
      settingsChainRef.current = settingsChainRef.current.then(loadOverrides).then((isRead) => {
        if (isRead && thenStatus) reload();
        setPendingReads((n) => n - 1);
      });
    },
    [loadOverrides, reload],
  );

  const queueWrite = (
    body: Record<string, unknown>,
    { onSaved, onFailed }: { onSaved?: () => void; onFailed: (err: unknown) => void },
  ) => {
    setPendingWrites((n) => n + 1);
    settingsChainRef.current = settingsChainRef.current
      .then(() =>
        apiRequest('/global-config/settings', { method: 'PUT', body: JSON.stringify(body) }),
      )
      .then(onSaved)
      .catch(onFailed)
      .finally(() => setPendingWrites((n) => n - 1));
  };

  // Both, because a row only says something while they agree on the choice, and
  // that may have been made in another window.
  const handleRefresh = () => {
    reload();
    queueRead();
  };

  useEffect(() => {
    // Counting the read doesn't depend on its answer, so this can't cause the
    // cascading render that the rule guards against.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (hasOpened) queueRead();
  }, [hasOpened, queueRead, freewayKeyVersion]);

  // Persists a per-provider routing choice: a specific instance, "Automatic"
  // (clears the override), or "Disabled" (excludes the provider from
  // Freeway's automatic pool entirely). It names only this provider, and `null`
  // clears: what another window has chosen for the others meanwhile must stay.
  // `canChange` guards what is on the screen, which an answer that is still to
  // come would take back. A failed PUT means that it may have diverged from the
  // server's, so the settings are read again.
  //
  // The two settings are independent — disabling a provider does not touch
  // its pinned instance, so re-enabling it restores that choice — but PUT
  // only ever carries `freewayDisabledProviders` when leaving or entering the
  // disabled set, matching the existing convention that an unrelated field
  // is never sent in a write it didn't change.
  const handleProviderRoutingChange = async (
    { providerKey, moduleId: baseModuleId }: FreewayStatusProvider,
    value: string | null,
  ) => {
    if (!canChange) return;
    const isOff = value === DISABLED_OVERRIDE_VALUE;
    const chosenId = !value || isOff || value === AUTOMATIC_OVERRIDE_VALUE ? undefined : value;
    const choice = Symbol(baseModuleId);
    lastChoiceRef.current.set(baseModuleId, choice);
    const isLast = () => lastChoiceRef.current.get(baseModuleId) === choice;
    if (!isOff && mayMeetUnmarked(baseModuleId)) {
      try {
        const change = (now: FreewaySetup) =>
          isLast() ? { ...now, chosenId, isDisabled: false } : now;
        if (!(await markFirstForFreeway(baseModuleId, change))) return;
        // A read that began meanwhile would take the choice back on the screen.
        await settingsChainRef.current;
        if (!isLast()) return;
      } catch (err) {
        if (!isLast()) return;
        toast.error(
          t('freeway.instanceOverrideSaveFailed', {
            provider: providerName(providerKey),
            message: (err as Error).message,
          }),
        );
        return;
      }
    }
    const wasDisabled = disabledProviders.has(baseModuleId);
    const body: {
      freewayInstanceOverrides?: Record<string, string | null>;
      freewayDisabledProviders?: Record<string, true | null>;
    } = {};

    if (isOff) {
      setDisabledProviders((prev) => new Set(prev).add(baseModuleId));
      body.freewayDisabledProviders = { [baseModuleId]: true };
    } else {
      // Somebody may have been asked for a mark meanwhile, and the choices read again.
      const nextOverrides = { ...(useModuleNamesStore.getState().freewayChoices ?? overrides) };
      if (chosenId === undefined) delete nextOverrides[baseModuleId];
      else nextOverrides[baseModuleId] = chosenId;
      showChoices(nextOverrides);
      body.freewayInstanceOverrides = { [baseModuleId]: chosenId ?? null };
      if (wasDisabled) {
        setDisabledProviders((prev) => new Set([...prev].filter((id) => id !== baseModuleId)));
        body.freewayDisabledProviders = { [baseModuleId]: null };
      }
    }

    queueWrite(body, {
      onSaved: reload,
      onFailed: (err) => {
        toast.error(
          t('freeway.instanceOverrideSaveFailed', {
            provider: providerName(providerKey),
            message: (err as Error).message,
          }),
        );
        // The server may have saved it all the same. If it is out of reach, what the
        // row said before the choice is the best there is.
        queueRead({ thenStatus: true });
      },
    });
  };

  const handleAlwaysContinueChange = (checked: boolean) => {
    if (!canChange) return;
    setAlwaysContinue(checked);
    queueWrite(
      { freewayAlwaysContinueBelowTarget: checked },
      {
        onFailed: (err) => {
          toast.error(t('freeway.alwaysContinueSaveFailed', { message: (err as Error).message }));
          queueRead();
        },
      },
    );
  };

  // Sent alone, like the other single-field writes. The score columns depend on
  // the priority, so a successful save refreshes the status table.
  const handlePriorityChange = (next: FreewayPriority) => {
    if (!canChange || next === priority) return;
    setPriority(next);
    queueWrite(
      { freewayPriority: next },
      {
        onSaved: reload,
        onFailed: (err) => {
          toast.error(t('freeway.alwaysContinueSaveFailed', { message: (err as Error).message }));
          queueRead();
        },
      },
    );
  };

  /** What the status says was chosen for this provider. */
  const choiceInStatus = ({ disabled, chosenId }: FreewayStatusProvider): string =>
    disabled ? DISABLED_OVERRIDE_VALUE : (chosenId ?? AUTOMATIC_OVERRIDE_VALUE);
  /** What the dropdown shows, at once after a change and also if Freeway can't use it. */
  const choiceOf = (provider: FreewayStatusProvider): string => {
    if (overridesState !== 'loaded') return choiceInStatus(provider);
    if (disabledProviders.has(provider.moduleId)) return DISABLED_OVERRIDE_VALUE;
    return overrides[provider.moduleId] ?? AUTOMATIC_OVERRIDE_VALUE;
  };
  const isAboutAnotherChoice = (provider: FreewayStatusProvider): boolean =>
    choiceOf(provider) !== choiceInStatus(provider);

  // A choice made in another window shows in the status first. Once for each status:
  // if the two still disagree afterwards, asking again would never end.
  const missesChoice =
    !loading &&
    pendingReads === 0 &&
    pendingWrites === 0 &&
    status !== staleStatus &&
    status.providers.some(isAboutAnotherChoice);
  const comparedStatusRef = useRef<FreewayStatusResponse | null>(null);
  useEffect(() => {
    if (!missesChoice || comparedStatusRef.current === status) return;
    comparedStatusRef.current = status;
    queueRead();
  }, [missesChoice, status, queueRead]);

  const instanceSelect = (provider: FreewayStatusProvider) => {
    const providerInstances = instances.filter(
      (instance) => instance.baseModuleId === provider.moduleId,
    );
    const selectedValue = choiceOf(provider);
    const optionLabel = (value: string): string => {
      if (value === AUTOMATIC_OVERRIDE_VALUE) return t('freeway.automaticOption');
      if (value === DISABLED_OVERRIDE_VALUE) return t('freeway.disabledOption');
      const instance = providerInstances.find(({ instanceId }) => instanceId === value);
      if (instance) return instance.displayName;
      const isGone = provider.leftOut === 'instance-gone' && provider.chosenId === value;
      return isGone ? t('freeway.deletedInstance') : value;
    };
    return (
      <Select
        value={selectedValue}
        onValueChange={(value) => {
          // base-ui also calls this for the option that is chosen already. Whoever goes back
          // to it doesn't want the one that is still being checked.
          if (value === selectedValue) lastChoiceRef.current.delete(provider.moduleId);
          else void handleProviderRoutingChange(provider, value);
        }}
        disabled={!canChange}
      >
        <SelectTrigger
          size="sm"
          // As a block, so that a name that is too long ends in "…".
          className="w-40 *:data-[slot=select-value]:block"
          data-testid={`freeway-instance-select-${provider.providerKey}`}
          aria-label={t('freeway.instanceSelectorAria', {
            provider: providerName(provider.providerKey),
          })}
          title={optionLabel(selectedValue)}
        >
          <SelectValue>{optionLabel}</SelectValue>
        </SelectTrigger>
        {/* Content sizes to the longest instance name instead of the 160px
            trigger (`w-(--anchor-width)` in ui/select.tsx), so a descriptive
            display name (`Name (slug)`) isn't clipped in the open list. `cn`
            (tailwind-merge) resolves this `w-max` against the base
            `w-(--anchor-width)` class, so it wins outright rather than stacking.
            Bounded below by the trigger's own `w-40` and above by 22rem so one
            pathological name can't blow out the popup. */}
        <SelectContent className="w-max min-w-40 max-w-[22rem]">
          <SelectItem value={AUTOMATIC_OVERRIDE_VALUE}>{t('freeway.automaticOption')}</SelectItem>
          {providerInstances.map((instance) => (
            <SelectItem key={instance.instanceId} value={instance.instanceId}>
              {instance.displayName}
            </SelectItem>
          ))}
          <SelectItem value={DISABLED_OVERRIDE_VALUE}>{t('freeway.disabledOption')}</SelectItem>
        </SelectContent>
      </Select>
    );
  };

  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setHasOpened(true);
      }}
    >
      <Card data-testid="freeway-panel">
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
          <CollapsibleTrigger
            ref={headingRef}
            className="group flex min-w-0 flex-1 scroll-mt-6 cursor-pointer items-start gap-2 text-left"
            data-testid="freeway-toggle"
            aria-label={t('freeway.toggleAria')}
          >
            <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-panel-open:rotate-180" />
            <div className="min-w-0">
              <CardTitle>{t('freeway.title')}</CardTitle>
              <CardDescription>{t('freeway.description')}</CardDescription>
            </div>
          </CollapsibleTrigger>
          {open && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleRefresh}
              disabled={loading}
              data-testid="freeway-refresh-button"
            >
              <RotateCcw className="size-3.5" />
              {t('freeway.refresh')}
            </Button>
          )}
        </CardHeader>
        <CollapsibleContent>
          <CardContent className="space-y-4">
            <div className="space-y-1">
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox
                  data-testid="freeway-always-continue"
                  checked={alwaysContinue}
                  disabled={!canChange}
                  onCheckedChange={(checked) => handleAlwaysContinueChange(checked === true)}
                />
                {t('freeway.alwaysContinue')}
              </label>
              <p className="pl-6 text-xs text-muted-foreground">
                {t('freeway.alwaysContinueHelp')}
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">{t('freeway.priority.label')}</span>
                <Select
                  value={priority}
                  onValueChange={(value) => handlePriorityChange(value as FreewayPriority)}
                  disabled={!canChange}
                >
                  <SelectTrigger
                    size="sm"
                    className="w-40"
                    data-testid="freeway-priority"
                    aria-label={t('freeway.priority.label')}
                  >
                    <SelectValue>{(value: string) => t(`freeway.priority.${value}`)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {FREEWAY_PRIORITIES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(`freeway.priority.${value}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-muted-foreground" data-testid="freeway-priority-help">
                {t(`freeway.priorityHelp.${priority}`)}
              </p>
            </div>
            {!vaultUnlocked && (
              <p
                className="text-sm text-muted-foreground"
                data-testid="freeway-vault-locked-notice"
              >
                {t('freeway.vaultLockedNotice')}
              </p>
            )}
            {loading && status.buckets.length === 0 ? (
              <p className="text-sm text-muted-foreground" data-testid="freeway-loading">
                {t('freeway.loading')}
              </p>
            ) : (
              <>
                {status.generatedAt > 0 && (
                  <p className="text-xs text-muted-foreground" data-testid="freeway-generated-at">
                    {t('freeway.generatedAtLabel', {
                      time: relativeTime(new Date(status.generatedAt)),
                    })}
                  </p>
                )}

                <div className="space-y-2">
                  <h3 className="text-sm font-medium">{t('freeway.sourcesTitle')}</h3>
                  {status.providers.length === 0 ? (
                    <p
                      className="text-sm text-muted-foreground"
                      data-testid="freeway-sources-empty"
                    >
                      {t('freeway.empty')}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {status.providers.map((provider) => (
                        <FreewayKeyLine
                          key={provider.providerKey}
                          provider={provider}
                          outdated={status === staleStatus || isAboutAnotherChoice(provider)}
                          instanceName={
                            instances.find(
                              ({ instanceId }) => instanceId === provider.pickedModuleId,
                            )?.displayName
                          }
                          cloud={cloud}
                          retrying={
                            provider.pickedModuleId !== undefined &&
                            retryingCredentialMarkIds.has(provider.pickedModuleId)
                          }
                          enabling={!onEnableModule || enablingModuleId !== null}
                          onEnable={(moduleId) => void handleEnable(moduleId)}
                          onRetry={handleCredentialMarkRetry}
                          onAddInstance={
                            instanceableProviders.includes(provider.moduleId)
                              ? onAddInstance
                              : undefined
                          }
                        >
                          {instanceSelect(provider)}
                        </FreewayKeyLine>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="text-sm font-medium">{t('freeway.statusTitle')}</h3>
                  {status.buckets.length === 0 ? (
                    <p className="text-sm text-muted-foreground" data-testid="freeway-status-empty">
                      {t('freeway.empty')}
                    </p>
                  ) : (
                    <Table data-testid="freeway-status-table">
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t('freeway.colModel')}</TableHead>
                          <TableHead>{t('freeway.colState')}</TableHead>
                          <TableHead>{t('freeway.colRemaining')}</TableHead>
                          <TableHead>{t('freeway.colNextReset')}</TableHead>
                          <TableHead>{t('freeway.colTranslation')}</TableHead>
                          <TableHead>{t('freeway.colSpeed')}</TableHead>
                          <TableHead>{t('freeway.colOverall')}</TableHead>
                          <TableHead>{t('freeway.colPassRate')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {statusRows.map((row) => {
                          if (row.kind === 'bucket') {
                            return (
                              <BucketRow
                                key={row.bucket.bucketKey}
                                bucket={row.bucket}
                                showRemaining
                                t={t}
                              />
                            );
                          }
                          // Pool header: the shared day-scale allowance rendered ONCE,
                          // taken from the first member (the server clamps every
                          // pooled bucket's effective remaining to the same shared
                          // figure) — never summed or re-derived here, so the panel
                          // can't drift from what the selector actually spends
                          // against.
                          const first = row.members[0];
                          return (
                            <Fragment key={`pool-${row.poolKey}`}>
                              <TableRow
                                data-testid={`freeway-pool-row-${row.poolKey}`}
                                className="bg-muted/40"
                              >
                                <TableCell>
                                  <div className="text-sm font-medium">
                                    {providerName(row.poolKey)}
                                  </div>
                                  <div className="text-xs text-muted-foreground">
                                    {t('freeway.sharedPoolLabel')}
                                  </div>
                                </TableCell>
                                <TableCell />
                                <TableCell data-testid={`freeway-pool-remaining-${row.poolKey}`}>
                                  {formatRemaining(first, t)}
                                </TableCell>
                                <TableCell>
                                  {new Date(first.nextResetAt).toLocaleString()}
                                </TableCell>
                                <TableCell />
                                <TableCell />
                                <TableCell />
                                <TableCell />
                              </TableRow>
                              {row.members.map((bucket) => (
                                <BucketRow
                                  key={bucket.bucketKey}
                                  bucket={bucket}
                                  showRemaining={false}
                                  t={t}
                                />
                              ))}
                            </Fragment>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}
