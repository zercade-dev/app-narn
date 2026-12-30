import { toErrorMessage, type GlobalConfig, type Project } from '@zercade-dev/narn-shared';

/** The switches a Freeway run goes by: the module rows of the project, and the workspace. */
export interface FreewaySettings {
  moduleConfigs: Project['moduleConfigs'];
  global: GlobalConfig;
}

/**
 * The switches as they are now, from the same places a run reads them at its
 * start. Whatever can't be read stays as it was in `before`.
 */
export async function freewaySettingsNow(
  before: FreewaySettings,
  load: { project: () => Promise<Project>; global: () => Promise<GlobalConfig> },
  log: {
    logger: { warn: (message: string, meta?: Record<string, unknown>) => void };
    logPrefix: string;
  },
): Promise<FreewaySettings> {
  const orBefore = async <T>(read: () => Promise<T>, kept: T): Promise<T> => {
    try {
      return await read();
    } catch (err) {
      warnFreewaySettingsUnavailable(log, err);
      return kept;
    }
  };
  const [moduleConfigs, global] = await Promise.all([
    orBefore(async () => (await load.project()).moduleConfigs, before.moduleConfigs),
    orBefore(load.global, before.global),
  ]);
  return { moduleConfigs, global };
}

export function warnFreewaySettingsUnavailable(
  { logger, logPrefix }: Parameters<typeof freewaySettingsNow>[2],
  err: unknown,
): void {
  logger.warn(`${logPrefix}:freeway-settings-unavailable`, { error: toErrorMessage(err) });
}
