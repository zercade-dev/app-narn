/**
 * Dispatched on `globalThis` with the project id as `detail` whenever that
 * project's orphans change outside the view showing them: the orphans tour
 * created or put back its practice orphan, or an orphan was accepted or
 * deleted. Whatever shows orphans or counts them reloads on it.
 */
export const ORPHANS_CHANGED_EVENT = 'guide:orphans-changed';
