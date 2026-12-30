/**
 * View store — single navigation owner for the app shell. `view` tracks
 * which top-level view is shown in the main area: `project` shows the
 * per-project section panels (default), `global-config` shows the
 * workspace-wide Global Config view, `translation-memory` shows the global
 * TM browser, `guide` shows the user guide, `account` (cloud only) holds
 * data export + account deletion, `legal` lists the public policy pages,
 * `changelog` shows recent release notes, `about-narn` shows the About NARN
 * page (these three live in the sidebar's "Page" group), `settings` shows
 * the Settings view (appearance/UI-language preferences, relocated from the
 * old sidebar footer), `join-project` (cloud only) shows the "Join a
 * project" invite-code redemption view — this is no longer in the sidebar's
 * "Page" group (joining now happens from a tab in the New Project sheet, see
 * `Sidebar.tsx`'s `JoinProjectForm` usage) and is reachable only via the
 * `/join` deep link (`lib/url-state.ts`), `connect` is for people who want
 * to work with their own agent, `welcome` is a one-time-per-load
 * landing screen shown by AppShell instead of the app's default view when
 * the vault store reports `setupRequired` (cloud mode, device not yet
 * enrolled) — not reachable from the sidebar. `activeTab` tracks which
 * project section is shown and survives switching to the workspace-level
 * views and back.
 */
import { create } from 'zustand';

export type ShellView =
  | 'project'
  | 'global-config'
  | 'translation-memory'
  | 'guide'
  | 'account'
  | 'legal'
  | 'changelog'
  | 'about-narn'
  | 'settings'
  | 'join-project'
  | 'connect'
  | 'welcome';

export type Tab =
  | 'config'
  | 'data'
  | 'strings'
  | 'compare'
  | 'review-source-ai'
  | 'review-translation-ai'
  | 'review-manual'
  | 'quality'
  | 'glossary'
  | 'category'
  | 'routing'
  | 'runs'
  | 'stage-details'
  | 'orphans'
  | 'backup'
  /** Per-project Text Styler (game-markup color/format editor); a project tab
   * (was a workspace view). Renders `ColorTextView`. */
  | 'color-text'
  /** Owner-only, cloud-managed-only; gated by `lib/tab-gating.ts`, not by
   * this type. Renders `SharingTab`. */
  | 'sharing';

/** The three Review tabs, addressed by a short alias from deep-links. */
export type ReviewSubTab = 'source-ai' | 'translation-ai' | 'manual';

/** Maps a deep-link alias to its top-level Review tab id. */
const REVIEW_TAB: Record<ReviewSubTab, Tab> = {
  'source-ai': 'review-source-ai',
  'translation-ai': 'review-translation-ai',
  manual: 'review-manual',
};

/** A text whose warnings an AI should check, and the tab to go back to on cancel. */
export interface PendingWarningCheck {
  projectId: string;
  entryId: string;
  language: string;
  from: Tab;
}

interface ViewStore {
  view: ShellView;
  activeTab: Tab;
  /**
   * Run id to focus inside a Review AI tab (deep-linked from the Activity
   * tab's "details" action). Cleared by the tab once consumed.
   */
  reviewRunId: string | null;
  /**
   * Run id whose AI-generated suggestions should be reopened for review,
   * deep-linked from the Activity tab's "review suggestions" action on a
   * completed category-gen / glossary-gen run. Consumed (and cleared) by the
   * owning Category / Glossary tab, which is selected via `activeTab` by
   * `openSuggestions`.
   */
  suggestionRunId: string | null;
  /**
   * Run id to focus in the Activity tab, set by `openRun` (a notification's
   * "View in Activity"). Cleared by the tab once consumed.
   */
  pendingRunId: string | null;
  /**
   * Pending entry-id scope for a category-generation run requested from
   * elsewhere (the String Table's "Generate Categories from Selection" bulk
   * action). Set together with a navigation to the Category tab by
   * `openCategoryGenScope`; CategoryTab reads it on mount to pre-fill
   * `entryIds` on its next suggestion run and auto-open the AI panel, then
   * clears it once consumed.
   */
  pendingCategoryGenScope: { entryIds: string[] } | null;
  /**
   * Text whose warnings should be checked, set by `openWarningCheck` ("Check
   * with AI" beside the warnings). The AI review of translations asks which AI
   * to use before it sends anything, then clears it. Opening another tab or view
   * clears it as well.
   */
  pendingWarningCheck: PendingWarningCheck | null;
  /**
   * Guide topic to open on the next render of the Guide view, set by
   * `openGuide`. Deliberately in-memory only (unlike the `/join` deep link in
   * `lib/url-state.ts`): it exists so an in-app "what is this?" affordance can
   * hand the reader straight to the relevant topic, not to make guide topics
   * addressable.
   *
   * `GuideView` only READS it — plain `setView` clears it, so opening the Guide
   * from the sidebar afterwards lands on the default topic instead of the last
   * deep-linked one. Clearing lives here rather than in GuideView because the
   * consumer would have to write to this store from an effect, which
   * `react-hooks/set-state-in-effect` (rightly) rejects.
   */
  pendingGuideSlug: string | null;
  /**
   * Set by `openFreeway`: the place where Freeway is set up should come into view
   * and take the focus. It usually isn't on the page yet at that moment, so it
   * reads this itself and clears it. Opening another tab or view clears it as
   * well. In memory only, like `pendingGuideSlug`.
   */
  pendingFreewayFocus: boolean;
  /** Selects a top-level view. Clears any pending guide topic (see above). */
  setView: (v: ShellView) => void;
  /** Selects a project section and switches the shell back to the project view. */
  setActiveTab: (tab: Tab) => void;
  /**
   * Opens the matching Review tab, optionally focusing a run's details. Used by
   * the Activity tab to deep-link into an AI-review run.
   */
  openReview: (sub: ReviewSubTab, runId?: string) => void;
  /** Opens the Activity tab focused on `runId`. */
  openRun: (runId: string) => void;
  /** Clears the pending run id (call after consuming it). */
  clearPendingRunId: () => void;
  /** Clears the focused review run id (call after consuming it). */
  clearReviewRunId: () => void;
  /**
   * Opens the Category or Glossary tab and asks it to reopen `runId`'s
   * suggestions for review. Used by the Activity tab so a generation run can be
   * reviewed after the dialog/panel that started it is gone.
   */
  openSuggestions: (tab: 'category' | 'glossary', runId: string) => void;
  /** Clears the focused suggestion run id (call after consuming it). */
  clearSuggestionRunId: () => void;
  /**
   * Opens the Category tab pre-scoped to generate categories for just these
   * entries. Used by the String Table's "Generate Categories from Selection"
   * bulk action (a cross-tab handoff — CategoryTab's AI panel is not a
   * portable dialog, so the scope travels via the store instead).
   */
  openCategoryGenScope: (entryIds: string[]) => void;
  /** Clears the pending category-gen scope (call after consuming it). */
  clearPendingCategoryGenScope: () => void;
  /**
   * Opens the AI review of translations to check the warnings of one text, and
   * remembers the tab that is open now.
   */
  openWarningCheck: (projectId: string, entryId: string, language: string) => void;
  /** Clears the pending warning check (call after consuming it). */
  clearPendingWarningCheck: () => void;
  /**
   * Opens the Guide view scrolled to a specific topic. Used by in-context help
   * affordances (e.g. the Pseudo Test tooltip on the Data tab) so "read more"
   * lands on the right page instead of the Guide's first topic.
   */
  openGuide: (slug: string) => void;
  /**
   * Opens the screen where Freeway is set up and has it shown there: the panel in
   * the global settings, or the card "Translation provider" in the project's
   * Config tab, which Simple mode has instead.
   */
  openFreeway: (screen: 'global-config' | 'config') => void;
  /** Clears the request to show Freeway (call after consuming it). */
  clearPendingFreewayFocus: () => void;
}

/**
 * Where a navigation leads. A request to show Freeway ends with it, and so does a
 * pending warning check, unless the AI review of translations stays open: that
 * tab takes the check out of the store once it is loaded, and would otherwise
 * find it on a later visit.
 */
function goTo(
  s: ViewStore,
  { view, activeTab = s.activeTab }: { view: ShellView; activeTab?: Tab },
): Pick<ViewStore, 'view' | 'activeTab' | 'pendingWarningCheck' | 'pendingFreewayFocus'> {
  const staysOpen = view === 'project' && activeTab === REVIEW_TAB['translation-ai'];
  return {
    view,
    activeTab,
    pendingWarningCheck: staysOpen ? s.pendingWarningCheck : null,
    pendingFreewayFocus: false,
  };
}

export const useViewStore = create<ViewStore>()((set) => ({
  view: 'project',
  activeTab: 'config',
  reviewRunId: null,
  suggestionRunId: null,
  pendingRunId: null,
  pendingCategoryGenScope: null,
  pendingWarningCheck: null,
  pendingGuideSlug: null,
  pendingFreewayFocus: false,
  setView: (view) => set((s) => ({ ...goTo(s, { view }), pendingGuideSlug: null })),
  setActiveTab: (activeTab) => set((s) => goTo(s, { view: 'project', activeTab })),
  openReview: (sub, runId) =>
    set((s) => ({
      ...goTo(s, { view: 'project', activeTab: REVIEW_TAB[sub] }),
      reviewRunId: runId ?? null,
    })),
  clearReviewRunId: () => set({ reviewRunId: null }),
  openRun: (runId) =>
    set((s) => ({ ...goTo(s, { view: 'project', activeTab: 'runs' }), pendingRunId: runId })),
  clearPendingRunId: () => set({ pendingRunId: null }),
  openSuggestions: (tab, runId) =>
    set((s) => ({ ...goTo(s, { view: 'project', activeTab: tab }), suggestionRunId: runId })),
  clearSuggestionRunId: () => set({ suggestionRunId: null }),
  openCategoryGenScope: (entryIds) =>
    set((s) => ({
      ...goTo(s, { view: 'project', activeTab: 'category' }),
      pendingCategoryGenScope: { entryIds },
    })),
  clearPendingCategoryGenScope: () => set({ pendingCategoryGenScope: null }),
  openWarningCheck: (projectId, entryId, language) =>
    set((s) => ({
      activeTab: REVIEW_TAB['translation-ai'],
      view: 'project',
      reviewRunId: null,
      pendingWarningCheck: { projectId, entryId, language, from: s.activeTab },
      pendingFreewayFocus: false,
    })),
  clearPendingWarningCheck: () => set({ pendingWarningCheck: null }),
  openGuide: (slug) => set((s) => ({ ...goTo(s, { view: 'guide' }), pendingGuideSlug: slug })),
  openFreeway: (screen) =>
    set((s) => ({
      ...goTo(
        s,
        screen === 'config' ? { view: 'project', activeTab: 'config' } : { view: 'global-config' },
      ),
      pendingFreewayFocus: true,
    })),
  clearPendingFreewayFocus: () => set({ pendingFreewayFocus: false }),
}));
