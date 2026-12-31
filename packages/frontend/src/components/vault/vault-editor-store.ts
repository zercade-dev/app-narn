/**
 * What the vault dialog shows, what is typed in it, and what happens on "Save". The keys
 * themselves are in the vault store. A copy is kept here, because the vault can be locked
 * or changed in another tab while somebody types, and what was typed has to stay.
 *
 * Saving has two steps. The vault comes first, and after that NARN Freeway hears about a
 * key of its own that is new or gone. If only the second one fails, the key is saved, and
 * "Try again" does nothing but that.
 */
import { create } from 'zustand';
import { newVaultKey, type FreewayStatusProvider, type KeyInfoMap } from '@zercade-dev/narn-shared';
import { ApiError, apiRequest } from '../../hooks/use-api.js';
import { keyFacts } from '../../lib/key-facts.js';
import { openVault } from '../../lib/open-vault.js';
import { noteFreewayKeyChange } from '../../stores/module-names-store.js';
import type { UiMode } from '../../stores/ui-settings-store.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { wordFinished } from './composition.js';
import {
  afterSaving,
  goOnFrom,
  hasTyped,
  mayHaveArrived,
  NO_CHANGES,
  pending,
  startDraft,
  toSave,
  withoutTier,
  withTakenName,
  type Changes,
  type Draft,
  type SentKeys,
} from './drafts.js';
import {
  tasksAfter,
  tasksNotDone,
  tasksThatApply,
  tasksToAskAbout,
  tasksWithKey,
  unmarkedUnseen,
  usersOfRemoved,
  withoutMarkForFreeway,
  withoutOwnKey,
  type FreewayTasks,
} from './freeway.js';
import {
  asksForTier,
  isSavedKey,
  nameOf,
  overviewOf,
  ownFreewayKey,
  placeOf,
  takesNewKey,
  type Answers,
  type ModuleAnswer,
  type VaultAnswer,
  type VaultOverview,
  type VaultProvider,
} from './overview.js';
import { sentence, type Sentence } from './sentence.js';

/** What a button does. With the key it is about, that finds it again later. */
export type Does =
  'open' | 'mark' | 'cancel' | 'submit' | 'remove' | 'undo' | 'another' | 'freeway' | 'advanced';

/** Where the keyboard goes once everything is drawn. */
export type FocusTarget =
  | { to: 'field'; vaultKey: string; field: 'key' | 'mark' }
  | { to: 'button'; vaultKey: string; does: Does }
  /** The first field that is in the way of saving. */
  | { to: 'wrong' }
  | { to: 'password'; select?: boolean }
  | { to: 'again' }
  | { to: 'title' };

/** Something that is only done if somebody says yes. */
export type Question =
  | { about: 'close' }
  | { about: 'let-go'; vaultKey: string; provider: VaultProvider; next: Sentence[] };

interface Opener {
  vaultKey: string;
  does: Does;
}

interface VaultEditorState extends Changes {
  isOpen: boolean;
  view: UiMode;
  answers: Answers;
  overview: VaultOverview;
  /** The modules and NARN Freeway are being asked for the first time. */
  isAsking: boolean;
  /** Something waits for the server, and everything else waits with it. */
  isBusy: boolean;
  /** Somebody tried to close the dialog meanwhile. */
  isClosingLater: boolean;
  /** Something stands in the form for another vault password, which nothing here saves. */
  hasNewPassword: boolean;
  /** The keys that can't be saved without a mark, since somebody tried. */
  wrong: ReadonlySet<string>;
  /** The keys that can't be saved under their name, since somebody tried. */
  misnamed: ReadonlySet<string>;
  /** The key that somebody was sent to for its mark, and why. */
  sentTo?: { vaultKey: string; why: Sentence };
  /** The keys whose fields came over from Simple by themselves. */
  moved: ReadonlySet<string>;
  /** What NARN Freeway has yet to hear, and why it hasn't. */
  tasks: FreewayTasks;
  refusal?: Sentence;
  /** After a save without an answer: how the keys are if it worked. */
  unsure?: SentKeys;
  /** Said at the password. */
  problem?: { sentences: Sentence[]; isPassword: boolean };
  /** Said above the keys, where it's about none of the fields. */
  notice?: { sentences: Sentence[]; isProblem: boolean };
  question?: Question;
  focus?: FocusTarget;
  /** To be read out. The same words with another `id` are read out again. */
  said?: { id: number; sentences: Sentence[] };

  open: (how: {
    view: UiMode;
    focusKey?: string;
    showSaved?: boolean;
    why?: Sentence;
  }) => Promise<void>;
  /** Without a question. Whatever the server still answers is for nobody then. */
  closeNow: () => void;
  /** Asks first if something that was typed would be lost. */
  close: () => void;
  noteNewPassword: (isTyped: boolean) => void;
  answer: (yes: boolean) => void;
  setView: (view: UiMode) => void;
  openFields: (vaultKey: string, to?: 'key' | 'mark', forFreeway?: boolean) => void;
  add: (provider: VaultProvider, forFreeway: boolean) => void;
  type: (vaultKey: string, draft: Draft) => void;
  /** From the fields of a key to the password, if nothing is missing. */
  submit: (vaultKey: string) => void;
  cancel: (vaultKey: string) => Promise<void>;
  remove: (vaultKey: string) => void;
  undo: (vaultKey: string) => Promise<void>;
  undoAll: () => Promise<void>;
  /** Has Freeway forget the key of its own that isn't in the vault. Asks first. */
  letGo: (vaultKey: string) => void;
  showInAdvanced: (vaultKey: string) => void;
  save: (password: string) => Promise<void>;
  /** Only what is left to tell NARN Freeway. The keys are saved. */
  tryAgain: () => Promise<void>;
  askAgain: () => Promise<void>;
  /** For whoever comes back from somewhere else, where they may have changed something. */
  lookAgain: () => Promise<void>;
}

type State = VaultEditorState;

// ---- the server

const NO_ANSWER = sentence('problem.offline');
const FAILED = sentence('problem.failed');

const codeOf = (err: unknown) =>
  err instanceof ApiError ? (err.data as { error?: string } | undefined)?.error : undefined;

/** Why something didn't work, for whoever wants to try again. */
const refusalOf = (err: unknown): Sentence => (err instanceof ApiError ? FAILED : NO_ANSWER);

/** Whether a save may have worked although this came back. */
const isUnclear = (err: unknown) => !(err instanceof ApiError) || err.status >= 500;

/** Who uses which key. That can change at any time, so it's asked again before it counts. */
async function askUsers(): Promise<Pick<Answers, 'modules' | 'freeway'>> {
  const [modules, freeway] = await Promise.allSettled([
    apiRequest<{ modules?: ModuleAnswer[] } | ModuleAnswer[]>('/modules'),
    apiRequest<{ providers?: FreewayStatusProvider[] }>('/freeway/status'),
  ]);
  const list = modules.status === 'fulfilled' ? modules.value : undefined;
  const instances = Array.isArray(list) ? list : list?.modules;
  const providers = freeway.status === 'fulfilled' ? freeway.value?.providers : undefined;
  return {
    ...(Array.isArray(instances) && { modules: instances }),
    ...(Array.isArray(providers) && { freeway: providers }),
  };
}

const vaultNow = (): VaultAnswer => {
  const { keys, keyInfo } = useVaultStore.getState();
  return { keys, keyInfo };
};

/** Does the tasks, each by itself. */
async function tellFreeway(tasks: FreewayTasks) {
  const left = new Map(tasks);
  const ownChoices: VaultProvider[] = [];
  let refusal: Sentence | undefined;
  for (const [id, { provider, vaultKey, isRemoval }] of tasks) {
    const body = isRemoval ? {} : { body: JSON.stringify({ vaultKey }) };
    try {
      await apiRequest(`/freeway/own-key/${encodeURIComponent(id)}`, {
        method: isRemoval ? 'DELETE' : 'PUT',
        ...body,
      });
      left.delete(id);
    } catch (err) {
      if (codeOf(err) === 'own-choice') {
        left.delete(id);
        ownChoices.push(provider);
      } else refusal = refusalOf(err);
    }
  }
  if (tasks.size > 0) noteFreewayKeyChange();
  return { tasks: left, refusal, ownChoices };
}

// ---- what is on the screen

const changesOf = ({ drafts, removed }: Changes): Changes => ({ drafts, removed });

/** Whether Simple has the fields for a key, or a place for them. */
function isInSimple(overview: VaultOverview, vaultKey: string, draft: Draft | undefined): boolean {
  const { entry } = placeOf(overview, vaultKey);
  if (!entry?.provider.isInSimple) return false;
  if (vaultKey === entry.main.vaultKey) return true;
  const own = ownFreewayKey(entry);
  if (own) return vaultKey === own.vaultKey;
  return draft?.forFreeway === true && takesNewKey(entry);
}

/** The typed keys that Simple has no place for, and that aren't in the vault yet. */
export const typedElsewhere = ({ overview, drafts }: Pick<State, 'overview' | 'drafts'>) =>
  [...drafts].filter(
    ([vaultKey, draft]) =>
      draft.value.trim() !== '' &&
      !isInSimple(overview, vaultKey, draft) &&
      !isSavedKey(placeOf(overview, vaultKey).key),
  ).length;

/** The keys that can't be saved without a mark. */
export const unmarkedKeys = (state: Pick<State, 'overview' | 'drafts' | 'removed'>) => [
  ...new Set([
    ...withoutTier(state.overview, changesOf(state)),
    ...withoutMarkForFreeway(state.overview, changesOf(state)),
  ]),
];

export const takenNames = (state: Pick<State, 'overview' | 'drafts' | 'removed'>) =>
  withTakenName(state.overview, changesOf(state));

export const countOf = ({
  overview,
  drafts,
  removed,
  unsure,
}: Pick<State, 'overview' | 'drafts' | 'removed' | 'unsure'>) =>
  pending(overview, { drafts, removed }, unsure);

export function isUnsaved(state: Pick<State, 'overview' | 'drafts' | 'removed' | 'unsure'>) {
  const { added, changed, removed } = countOf(state);
  return added + changed + removed > 0;
}

/** Whether closing the dialog would lose something that somebody typed. */
export const wouldLose = (state: State) =>
  isUnsaved(state) || state.hasNewPassword || hasTyped(state.overview, state.drafts);

/** What a save before left undone. */
export const unfinished = ({ tasks }: Pick<State, 'tasks'>): Sentence[] =>
  [...tasks.values()].map(({ provider, isRemoval }) =>
    sentence(isRemoval ? 'changes.stillLinked' : 'changes.notLinked', { provider: provider.name }),
  );

let saidCount = 0;
const readOut = (sentences: Sentence[]): Pick<State, 'said'> => {
  saidCount += 1;
  return { said: { id: saidCount, sentences } };
};

const NOTHING_UNSAVED = {
  ...NO_CHANGES,
  wrong: new Set<string>(),
  misnamed: new Set<string>(),
  moved: new Set<string>(),
  unsure: undefined,
};

const NO_KEYS: Answers = { vault: { keys: [], keyInfo: {} } };

const CLOSED = {
  isOpen: false,
  isBusy: false,
  isClosingLater: false,
  hasNewPassword: false,
  isAsking: false,
  sentTo: undefined,
  ...NOTHING_UNSAVED,
  problem: undefined,
  notice: undefined,
  question: undefined,
  focus: undefined,
  said: undefined,
};

export const useVaultEditorStore = create<VaultEditorState>()((set, get) => {
  /** Counts how often the dialog was opened or closed, for answers that come too late. */
  let visit = 0;
  /** Where the keyboard goes back to from the fields of a key. */
  let openers = new Map<string, Opener>();
  /**
   * The keys that somebody was warned about because nobody could be asked who uses them: the
   * removed ones, and the ones without a mark that NARN Freeway could go on with.
   */
  let warned = new Set<string>();
  /** The keys that a save without an answer has removed after all. */
  let gone: SentKeys = new Map();

  /**
   * Every change of what is shown goes through here. Fields that are open never go away
   * with one: if Simple has no place for them any more, they go on in Advanced.
   */
  const show = (change: Partial<State>) => {
    const before = get();
    const next = { ...before, ...change };
    if (change.answers) next.overview = overviewOf(change.answers);
    const { view, overview, drafts } = next;
    if (view === 'simple' && before.view === 'simple') {
      const homeless = [...drafts].filter(
        ([vaultKey, draft]) =>
          !isInSimple(overview, vaultKey, draft) &&
          (!before.drafts.has(vaultKey) ||
            isInSimple(before.overview, vaultKey, before.drafts.get(vaultKey))),
      );
      if (homeless.length > 0) {
        const names = homeless.map(([key]) => placeOf(overview, key).entry?.provider.name ?? key);
        next.view = 'advanced';
        // Who asked for fields that only Advanced has sees that by the fields themselves.
        const moving = homeless.filter(([vaultKey]) => before.drafts.has(vaultKey));
        next.moved = new Set([...next.moved, ...moving.map(([vaultKey]) => vaultKey)]);
        if (moving.length > 0) {
          const other = next.said === before.said ? [] : (next.said?.sentences ?? []);
          const moved = [...new Set(names)].map((provider) => sentence('view.moved', { provider }));
          Object.assign(next, readOut([...other, ...moved]));
        }
      }
    }
    // Maybe a mark was only missing because of what is different now.
    if (next.wrong.size > 0) {
      const unmarked = unmarkedKeys(next);
      next.wrong = new Set([...next.wrong].filter((vaultKey) => unmarked.includes(vaultKey)));
    }
    set(next);
  };

  const tellProblem = (sentences: Sentence[], isPassword = false) => {
    // Without the bar there is no place for it there.
    if (isUnsaved(get())) {
      show({
        problem: { sentences, isPassword },
        focus: { to: 'password', select: isPassword },
      });
    } else show({ notice: { sentences, isProblem: true }, focus: { to: 'title' } });
  };

  const tellChanged = (more: Sentence[] = []) => {
    if (isUnsaved(get())) return tellProblem([sentence('problem.changedElsewhere'), ...more]);
    const sentences = [sentence('problem.changedNothingLeft')];
    show({ notice: { sentences, isProblem: false }, focus: { to: 'title' } });
  };

  const tellLocked = () => {
    const { overview, drafts, hasNewPassword } = get();
    const isTyped = hasNewPassword || hasTyped(overview, drafts);
    tellProblem([sentence('problem.locked'), ...(isTyped ? [sentence('problem.typedStays')] : [])]);
  };

  /** Does something that waits for the server. A second one isn't started meanwhile. */
  const alone = async (work: (isHere: () => boolean) => Promise<void>) => {
    if (get().isBusy) return;
    const mine = visit;
    const isHere = () => mine === visit;
    set({ isBusy: true, problem: undefined, notice: undefined });
    try {
      await work(isHere);
    } finally {
      if (isHere()) set({ isBusy: false, isClosingLater: false });
    }
  };

  /** What is left of the changes with other answers of the server, see `goOnFrom`. */
  const mergedWith = (answers: Answers) => {
    const { overview, unsure } = get();
    return goOnFrom(overview, overviewOf(answers), changesOf(get()), unsure);
  };

  /**
   * Takes over how the keys are now. Says whether somebody has to look at it before it's
   * saved.
   */
  const catchUp = (vault: VaultAnswer): boolean => {
    const answers = { ...get().answers, vault };
    const { isChanged, ...changes } = mergedWith(answers);
    const isThere = (vaultKey: string) => vault.keys.includes(vaultKey);
    gone = new Map(
      [...gone, ...(get().unsure ?? [])].filter(
        ([vaultKey, sent]) => !sent.isSaved && !isThere(vaultKey),
      ),
    );
    show({ answers, ...changes, unsure: undefined });
    return isChanged;
  };

  const askAndShow = async (isHere: () => boolean) => {
    const users = await askUsers();
    if (isHere()) show({ answers: { ...get().answers, ...users } });
    return users;
  };

  /** What was known and couldn't be asked again now, so that it may be wrong. */
  const unasked = (before: Answers, users: Awaited<ReturnType<typeof askUsers>>): Sentence[] => {
    if (before.modules && !users.modules) return [sentence('incomplete.instances')];
    return before.freeway && !users.freeway ? [sentence('incomplete.freeway')] : [];
  };

  /** Before keys are saved although nobody could be asked who uses them. */
  const warningOf = (why: Sentence[], unmarked: readonly string[]): Sentence[] => {
    if (unmarked.length === 0) return [...why, sentence('changes.removeAnyway')];
    const { overview } = get();
    return [
      sentence(overview.complete ? 'incomplete.freeway' : 'incomplete.instances'),
      ...unmarked.map((vaultKey) => {
        const { entry, key } = placeOf(overview, vaultKey);
        return sentence('freeway.thenUnmarked', { key: nameOf(entry, key) });
      }),
      sentence('changes.saveAnyway'),
    ];
  };

  /**
   * Whether something can't be saved yet: a key without its mark, or one with the name of
   * another. Then this says it at the fields, and leads to the first of them.
   */
  const hasToWait = (): boolean => {
    const unmarked = unmarkedKeys(get());
    const misnamed = takenNames(get());
    if (unmarked.length + misnamed.length === 0) return false;
    const drafts = new Map(get().drafts);
    for (const vaultKey of unmarked) {
      // Nobody has opened the fields of the key that NARN Freeway goes on with.
      if (drafts.has(vaultKey)) continue;
      drafts.set(vaultKey, startDraft(get().overview, vaultKey, drafts));
      openers.set(vaultKey, { does: 'mark', vaultKey });
    }
    const provider = placeOf(get().overview, misnamed[0] ?? '').entry?.provider;
    const isHidden = [...unmarked, ...misnamed].some(
      (vaultKey) => !isInSimple(get().overview, vaultKey, drafts.get(vaultKey)),
    );
    show({
      drafts,
      ...(isHidden && { view: 'advanced' }),
      wrong: new Set(unmarked),
      misnamed: new Set(misnamed),
      focus: { to: 'wrong' },
      ...readOut([
        ...(provider ? [sentence('fields.nameTaken', { provider: provider.name })] : []),
        ...(unmarked.length > 0 ? [sentence('tier.choose')] : []),
      ]),
    });
    return true;
  };

  /** Opens the vault if it was locked meanwhile, and says so if nobody does. */
  const openAgain = async (isHere: () => boolean): Promise<boolean> => {
    const isOpen = await openVault();
    if (!isHere()) return false;
    if (!isOpen) tellLocked();
    return isOpen;
  };

  /**
   * Tells NARN Freeway about its new key, or that its key is gone, and tries again what is
   * left from before.
   */
  const followSaved = async (saved: SentKeys, vault: VaultAnswer, isHere: () => boolean) => {
    const isRemoval = [...saved.values()].some(({ isSaved }) => !isSaved);
    let isAsked = true;
    // It may have been the key of Freeway. And what is left from before may not be right
    // any more, because another tab can have given Freeway a new key since.
    if (get().tasks.size > 0 || (isRemoval && !get().overview.complete)) {
      const users = await askAndShow(isHere);
      if (!isHere()) return [];
      isAsked = users.modules !== undefined;
    }
    const { tasks: before, answers, overview, drafts } = get();
    const now = overviewOf({ ...answers, vault });
    const left = isAsked ? tasksThatApply(now, before) : tasksWithKey(now, before);
    const added = tasksAfter(overview, drafts, saved);
    const { ready, waiting } = tasksToAskAbout(now, isAsked ? new Map([...left, ...added]) : added);
    const outcome = await tellFreeway(ready);
    if (!isHere()) return [];
    const unaskedTasks = isAsked ? [] : [...left].filter(([id]) => !added.has(id));
    set({
      tasks: new Map([...unaskedTasks, ...waiting, ...outcome.tasks]),
      refusal: outcome.refusal,
    });
    return outcome.ownChoices;
  };

  /**
   * The same after a save whose answer got lost, if it did remove keys: nobody presses
   * "Save" for them again.
   */
  const followGone = async (isHere: () => boolean) => {
    const removed = gone;
    gone = new Map();
    if (removed.size === 0) return;
    await askAndShow(isHere);
    if (!isHere() || tasksAfter(get().overview, get().drafts, removed).size === 0) return;
    await followSaved(removed, get().answers.vault, isHere);
    if (isHere()) await askAndShow(isHere);
  };

  /** Says what is left of telling NARN Freeway about its keys. */
  const tellOutcome = (ownChoices: readonly VaultProvider[]) => {
    const { tasks, refusal } = get();
    const chosen = ownChoices.map(({ name }) => sentence('changes.ownChoice', { provider: name }));
    show({
      ...(chosen.length > 0 && { notice: { sentences: chosen, isProblem: false } }),
      focus: { to: tasks.size > 0 ? 'again' : 'title' },
      ...readOut([...unfinished(get()), ...(tasks.size > 0 && refusal ? [refusal] : [])]),
    });
  };

  /**
   * The first of these keys that somebody still has to mark. One that is to be removed, or
   * has its mark already, only has to be saved, and opening its fields would take the
   * removal back.
   */
  const firstToMark = (unmarked: readonly string[]) =>
    unmarked.find((key) => !get().removed.has(key) && !get().drafts.get(key)?.tier);

  const closeNow = () => {
    visit += 1;
    set(CLOSED);
  };

  /** Everything is saved and nothing is left to do. */
  const finish = () => {
    closeNow();
    set(readOut([sentence('changes.saved')]));
  };

  /** After the vault has saved something. What was typed is still in `drafts`. */
  const goOnAfterSaving = async (saved: SentKeys, vault: VaultAnswer, isHere: () => boolean) => {
    const ownChoices = await followSaved(saved, vault, isHere);
    if (!isHere()) return;
    const { overview, drafts, hasNewPassword } = get();
    // What this save couldn't take, such as a name without a key. Closing would lose it.
    const rest = new Map(
      [...drafts].filter(
        ([vaultKey, draft]) =>
          !saved.has(vaultKey) && hasTyped(overview, new Map([[vaultKey, draft]])),
      ),
    );
    const isAllDone = () => get().tasks.size + ownChoices.length === 0;
    const isNothingLeft = rest.size === 0 && !hasNewPassword;
    if (isAllDone() && isNothingLeft) return finish();
    const users = await askUsers();
    if (!isHere()) return;
    show({
      ...NOTHING_UNSAVED,
      drafts: rest,
      answers: { vault, ...users },
      // Only the answer may have got lost.
      tasks: tasksNotDone(overviewOf({ vault, ...users }), get().tasks),
    });
    if (!isAllDone()) return tellOutcome(ownChoices);
    if (isNothingLeft) return finish();
    const sentences = [sentence('changes.saved')];
    show({
      notice: { sentences, isProblem: false },
      focus: { to: 'title' },
      ...readOut(sentences),
    });
  };

  const send = async (password: string, isHere: () => boolean) => {
    // Name and mark are only saved together, so an old one would replace what another tab
    // saved, and turn a billed key back into a free one.
    if (!(await openAgain(isHere))) return;
    const said = usersOfRemoved(get().overview, changesOf(get()));
    const isChanged = catchUp(vaultNow());
    await followGone(isHere);
    if (!isHere()) return;
    if (isChanged) return showChanged(isHere);
    const { removed } = get();
    if (removed.size > 0 || unmarkedUnseen(get().overview, changesOf(get())).length > 0) {
      const { answers } = get();
      const users = await askAndShow(isHere);
      if (!isHere()) return;
      const now = [...usersOfRemoved(get().overview, changesOf(get()))];
      if (!now.every(([vaultKey, text]) => said.get(vaultKey) === text)) {
        const why = [sentence('changes.usersChanged'), sentence('changes.removeAnyway')];
        return tellProblem(why);
      }
      const why = removed.size > 0 ? unasked(answers, users) : [];
      const unmarked = unmarkedUnseen(get().overview, changesOf(get()));
      const about = [...(why.length > 0 ? removed : []), ...unmarked];
      const isNew = about.some((vaultKey) => !warned.has(vaultKey));
      warned = new Set(about);
      // Only once, or nobody could ever remove a key.
      if (isNew) return tellProblem(warningOf(why, unmarked));
    }
    // Nothing is left if the last save had no answer, but worked.
    if (!isUnsaved(get())) return goOnAfterSaving(new Map(), get().answers.vault, isHere);
    // Another tab may have given this name to a key of its own.
    if (hasToWait()) return;

    const { overview, answers } = get();
    const changes = changesOf(get());
    const saving = afterSaving(overview, changes);
    const { updates, keyInfo } = toSave(overview, changes);
    try {
      const res = await useVaultStore
        .getState()
        .updateCredentials(
          updates,
          password,
          Object.keys(keyInfo).length > 0 ? keyInfo : undefined,
        );
      if (!isHere()) return;
      const isKnown = res.unlocked !== false;
      const vault = isKnown
        ? { keys: res.keys, keyInfo: res.keyInfo }
        : vaultAfter(answers.vault, saving);
      await goOnAfterSaving(saving, vault, isHere);
    } catch (err) {
      if (isHere()) await tellRefusal(err, saving, isHere);
    }
  };

  const tellRefusal = async (err: unknown, saving: SentKeys, isHere: () => boolean) => {
    switch (codeOf(err)) {
      case 'invalid-password':
        return tellProblem([sentence('errorInvalidPassword')], true);
      case 'vault-locked':
        return tellLocked();
      // Another tab was faster, between the question and the save.
      case 'bad-key-info': {
        if (!(await openAgain(isHere))) return;
        catchUp(vaultNow());
        await followGone(isHere);
        if (isHere()) await showChanged(isHere);
        return;
      }
      default:
        if (isUnclear(err)) set({ unsure: saving });
        tellProblem([refusalOf(err)]);
    }
  };

  /** Shows what another tab changed, before anything of this dialog is saved. */
  const showChanged = async (isHere: () => boolean) => {
    const { answers } = get();
    const users = await askAndShow(isHere);
    if (!isHere()) return;
    const why = get().removed.size > 0 ? unasked(answers, users) : [];
    warned = new Set(why.length > 0 ? get().removed : []);
    tellChanged(why);
  };

  /**
   * Takes back what isn't saved. After a save without an answer nobody knows what is
   * there, so the server is asked first, and nothing changes if it doesn't answer.
   * Without a key it's about everything.
   */
  const takeBack = async (change: () => void, vaultKey?: string) => {
    if (get().isBusy) return;
    let [isKnown, isChanged] = [true, false];
    if (get().unsure) {
      isKnown = false;
      await alone(async (isHere) => {
        try {
          await useVaultStore.getState().refresh({ background: true });
        } catch (err) {
          if (isHere()) tellProblem([refusalOf(err)]);
          return;
        }
        if (!isHere()) return;
        if (!(await openAgain(isHere))) return;
        const { overview: before, unsure: sent = new Map() } = get();
        await askAndShow(isHere);
        if (!isHere()) return;
        isChanged = catchUp(vaultNow());
        await followGone(isHere);
        if (!isHere()) return;
        // Its field goes away with that, and the line may look as if nothing had happened.
        if (vaultKey && mayHaveArrived(before, get().overview, sent, vaultKey)) isChanged = true;
        isKnown = true;
      });
    }
    if (!isKnown) return;
    change();
    // The next save wouldn't notice it any more.
    if (isChanged && vaultKey) tellChanged();
  };

  /** What happens at a provider if Freeway forgets the key of its own that isn't there. */
  const withoutOwn = (overview: VaultOverview, vaultKey: string) => {
    const { entry } = placeOf(overview, vaultKey);
    // Without what is typed or marked for removal: none of that is saved with it.
    const changes: Changes = { ...NO_CHANGES, removed: new Set([vaultKey]) };
    return {
      provider: entry?.provider,
      unmarked: withoutMarkForFreeway(overview, changes),
      next: entry ? withoutOwnKey(overview, entry, changes) : [],
    };
  };

  const letGoNow = ({ vaultKey, provider, next }: Extract<Question, { about: 'let-go' }>) =>
    alone(async (isHere) => {
      if (!(await openAgain(isHere))) return;
      const users = await askUsers();
      if (!isHere()) return;
      if (!users.modules) return tellFailure(FAILED);
      const vault = vaultNow();
      const now = overviewOf({ vault, ...users });
      const tasks = tasksThatApply(
        now,
        new Map([[provider.id, { provider, vaultKey, isRemoval: true as const }]]),
      );
      const said = withoutOwn(now, vaultKey);
      const isAsSaid =
        said.unmarked.length === 0 && JSON.stringify(said.next) === JSON.stringify(next);
      if (tasks.size === 0 || !isAsSaid) {
        takeOverIfUnchanged(vault, users);
        return tellChanged();
      }
      const { refusal } = await tellFreeway(tasks);
      const later = await askUsers();
      if (!isHere()) return;
      takeOverIfUnchanged(vault, later);
      if (refusal && tasksNotDone(get().overview, tasks).size > 0) return tellFailure(refusal);
      show({ focus: { to: 'title' }, ...readOut([sentence('changes.saved')]) });
    });

  const tellFailure = (why: Sentence) =>
    show({ notice: { sentences: [why], isProblem: true }, focus: { to: 'title' } });

  /**
   * Shows who uses which key now. How the keys are only counts if nothing is unsaved, or
   * the next save wouldn't notice what another tab changed.
   */
  const takeOverIfUnchanged = (vault: VaultAnswer, users: Awaited<ReturnType<typeof askUsers>>) => {
    const { drafts, removed, answers, tasks } = get();
    const isUntouched = drafts.size + removed.size === 0;
    const next = { ...answers, ...users, ...(isUntouched && { vault }) };
    show({ answers: next, tasks: tasksNotDone(overviewOf(next), tasks) });
  };

  return {
    ...CLOSED,
    view: 'simple',
    answers: NO_KEYS,
    overview: overviewOf(NO_KEYS),
    tasks: new Map(),
    refusal: undefined,

    open: async ({ view, focusKey, showSaved = false, why }) => {
      const sentTo = focusKey !== undefined && why ? { vaultKey: focusKey, why } : undefined;
      const goToAsked = () => {
        if (focusKey === undefined) return;
        const { key } = placeOf(get().overview, focusKey);
        const goesToMark = showSaved && isSavedKey(key) && keyFacts(focusKey).ask !== 'from-key';
        get().openFields(focusKey, goesToMark ? 'mark' : 'key');
      };
      // Somebody asks for a key while the dialog is there. What is typed in it stays.
      if (get().isOpen) {
        set({ sentTo });
        return goToAsked();
      }
      visit += 1;
      const mine = visit;
      openers = new Map();
      warned = new Set();
      gone = new Map();
      const answers = { vault: vaultNow() };
      set({ ...CLOSED, isOpen: true, isAsking: true, view, answers, sentTo });
      set({ overview: overviewOf(answers) });
      const users = await askUsers();
      await wordFinished();
      if (mine !== visit) return;
      const next = { ...get().answers, ...users };
      const { isChanged: _, ...changes } = mergedWith(next);
      show({
        answers: next,
        ...changes,
        isAsking: false,
        tasks: tasksNotDone(overviewOf(next), get().tasks),
      });
      if (get().drafts.size === 0) goToAsked();
    },

    closeNow,

    close: () => {
      if (get().isBusy) set({ isClosingLater: true });
      else if (wouldLose(get())) set({ question: { about: 'close' } });
      else closeNow();
    },

    noteNewPassword: (isTyped) => set({ hasNewPassword: isTyped }),

    answer: (yes) => {
      const { question } = get();
      set({ question: undefined });
      if (!yes || !question) return;
      if (question.about === 'close') closeNow();
      else void letGoNow(question);
    },

    setView: (view) => show({ view, moved: new Set() }),

    openFields: (vaultKey, to, asFreeways = false) => {
      if (get().isBusy) return;
      const { overview, removed, view } = get();
      const { key } = placeOf(overview, vaultKey);
      const field = to ?? (asksForTier(key) ? 'mark' : 'key');
      // What only Freeway misses can only be a free key. The default instance takes billed ones too.
      const forFreeway = asFreeways || (key.forFreeway && !key.isDefault && !isSavedKey(key));
      const drafts = new Map(get().drafts);
      if (!drafts.has(vaultKey)) {
        drafts.set(vaultKey, startDraft(overview, vaultKey, drafts, { forFreeway }));
      }
      if (!openers.has(vaultKey) || isSavedKey(key)) {
        openers.set(vaultKey, { does: field === 'mark' ? 'mark' : 'open', vaultKey });
      }
      const isHere = view === 'advanced' || isInSimple(overview, vaultKey, drafts.get(vaultKey));
      show({
        drafts,
        removed: new Set([...removed].filter((one) => one !== vaultKey)),
        view: isHere ? view : 'advanced',
        focus: { to: 'field', vaultKey, field },
      });
    },

    add: (provider, forFreeway) => {
      const vaultKey = newVaultKey(provider.vaultKey);
      const does = forFreeway ? 'freeway' : 'another';
      openers.set(vaultKey, { does, vaultKey: provider.vaultKey });
      get().openFields(vaultKey, 'key', forFreeway);
    },

    type: (vaultKey, draft) => {
      if (get().isBusy) return;
      show({ drafts: new Map(get().drafts).set(vaultKey, draft), problem: undefined });
    },

    submit: (vaultKey) => {
      const { overview, drafts, unsure } = get();
      const draft = drafts.get(vaultKey);
      if (!draft || get().isBusy) return;
      const { key } = placeOf(overview, vaultKey);
      if (!isSavedKey(key) && !draft.value.trim()) {
        return set({ focus: { to: 'field', vaultKey, field: 'key' } });
      }
      const isChange = afterSaving(overview, changesOf(get())).has(vaultKey);
      // Fields in which nothing was changed are done, too.
      if (!isChange && !unsure) return void get().cancel(vaultKey);
      if (!hasToWait()) set({ focus: { to: 'password' } });
    },

    cancel: (vaultKey) =>
      takeBack(() => {
        const drafts = new Map(get().drafts);
        drafts.delete(vaultKey);
        const without = (keys: ReadonlySet<string>) =>
          new Set([...keys].filter((one) => one !== vaultKey));
        const opener = openers.get(vaultKey) ?? { vaultKey, does: 'open' };
        openers.delete(vaultKey);
        show({
          drafts,
          wrong: without(get().wrong),
          misnamed: without(get().misnamed),
          moved: without(get().moved),
          problem: undefined,
          focus: { to: 'button', ...opener },
        });
      }, vaultKey),

    remove: (vaultKey) => {
      if (get().isBusy) return;
      show({
        removed: new Set([...get().removed, vaultKey]),
        problem: undefined,
        focus: { to: 'button', vaultKey, does: 'undo' },
      });
    },

    undo: (vaultKey) =>
      takeBack(
        () =>
          show({
            removed: new Set([...get().removed].filter((one) => one !== vaultKey)),
            problem: undefined,
            focus: { to: 'button', vaultKey, does: 'remove' },
          }),
        vaultKey,
      ),

    undoAll: () =>
      takeBack(() => {
        openers = new Map();
        warned = new Set();
        show({ ...NOTHING_UNSAVED, problem: undefined, focus: { to: 'title' } });
      }),

    letGo: (vaultKey) => {
      if (get().isBusy) return;
      const { provider, unmarked, next } = withoutOwn(get().overview, vaultKey);
      if (!provider) return;
      if (unmarked.length === 0) {
        return set({ question: { about: 'let-go', vaultKey, provider, next } });
      }
      // The marks have to be saved before that, or the keys have to be gone.
      const first = firstToMark(unmarked);
      if (first === undefined) set({ focus: { to: 'password' } });
      else get().openFields(first, 'mark');
      const sentences = [...(first === undefined ? [] : next), sentence('freeway.removeAgain')];
      show({ notice: { sentences, isProblem: false } });
    },

    showInAdvanced: (vaultKey) =>
      show({ view: 'advanced', focus: { to: 'button', vaultKey, does: 'open' } }),

    save: async (password) => {
      if (get().isBusy || hasToWait()) return;
      if (!password.trim()) return tellProblem([sentence('problem.noPassword')], true);
      await alone((isHere) => send(password, isHere));
    },

    tryAgain: async () => {
      let question: { vaultKey?: string; sentences: Sentence[] } | undefined;
      await alone(async (isHere) => {
        if (!(await openAgain(isHere))) return;
        const users = await askUsers();
        if (!isHere()) return;
        // Without a word about the keys, this could undo what another tab did meanwhile.
        if (!users.modules) {
          set({ refusal: FAILED });
          return tellOutcome([]);
        }
        const vault = vaultNow();
        const now = overviewOf({ vault, ...users });
        const { ready, waiting, unmarked } = tasksToAskAbout(now, tasksThatApply(now, get().tasks));
        const outcome = await tellFreeway(ready);
        const later = await askUsers();
        if (!isHere()) return;
        set({ tasks: new Map([...waiting, ...outcome.tasks]), refusal: outcome.refusal });
        takeOverIfUnchanged(vault, later);
        if (unmarked.length > 0) {
          const first = firstToMark(unmarked);
          if (first === undefined) {
            question = { sentences: [sentence('changes.saveFirst')] };
            return;
          }
          const { entry } = placeOf(now, first);
          const removed = new Set([...waiting.values()].map(({ vaultKey }) => vaultKey));
          const next = entry && withoutOwnKey(now, entry, { ...NO_CHANGES, removed });
          question = { vaultKey: first, sentences: next ?? [sentence('tier.choose')] };
          return;
        }
        if (get().tasks.size + outcome.ownChoices.length > 0) {
          return tellOutcome(outcome.ownChoices);
        }
        if (!wouldLose(get()) && get().drafts.size === 0) return finish();
        show({ focus: { to: 'title' }, ...readOut([sentence('changes.saved')]) });
      });
      if (!question) return;
      // "Save" sends the removal again with the mark.
      if (question.vaultKey === undefined) set({ focus: { to: 'password' } });
      else get().openFields(question.vaultKey, 'mark');
      show({ notice: { sentences: question.sentences, isProblem: false } });
    },

    askAgain: () =>
      alone(async (isHere) => {
        const users = await askUsers();
        await wordFinished();
        if (!isHere()) return;
        show({ answers: { ...get().answers, ...users }, focus: { to: 'title' } });
      }),

    lookAgain: async () => {
      const { isOpen, isAsking, answers } = get();
      // After a save without an answer the next press finds out what is there.
      const canLook = () => !get().isBusy && get().unsure === undefined;
      if (!isOpen || isAsking || !canLook()) return;
      const mine = visit;
      const isHere = () => mine === visit;
      await useVaultStore
        .getState()
        .refresh({ background: true })
        .catch(() => {});
      const users = await askUsers();
      await wordFinished();
      // What was saved meanwhile is newer than this.
      if (!isHere() || !canLook() || get().answers !== answers) return;
      if (!useVaultStore.getState().unlocked || !users.modules || !users.freeway) return;
      const next = { vault: vaultNow(), ...users };
      const { isChanged, ...changes } = mergedWith(next);
      // Something that is changed here was changed there too. Saving says so, and until
      // then nothing that was typed goes away.
      if (isChanged) return;
      warned = new Set();
      show({
        answers: next,
        ...changes,
        tasks: tasksNotDone(overviewOf(next), get().tasks),
      });
    },
  };
});

/** How the keys are after a save, for when the vault was locked meanwhile and says nothing. */
function vaultAfter({ keys, keyInfo }: VaultAnswer, saved: SentKeys): VaultAnswer {
  const next: KeyInfoMap = { ...keyInfo };
  for (const [vaultKey, { isSaved, name, tier }] of saved) {
    if (isSaved) next[vaultKey] = { ...(name && { name }), ...(tier && { tier }) };
    else delete next[vaultKey];
  }
  return {
    keys: [
      ...keys.filter((vaultKey) => saved.get(vaultKey)?.isSaved !== false),
      ...[...saved].flatMap(([vaultKey, { isSaved }]) =>
        isSaved && !keys.includes(vaultKey) ? [vaultKey] : [],
      ),
    ],
    keyInfo: next,
  };
}
