/**
 * What a run says when its instance may not send any more and no other provider
 * can go on. Every sentence of that kind is here.
 */
import type {
  ControlledFailureReason,
  FailureCode,
  FreewayLeftOutReason,
} from '@zercade-dev/narn-shared';
import { controlledFailureCode } from '../M9/failure-code.js';
import {
  freewayBucketBaseModuleId,
  loadFreewayPicks,
  ownLeftOutReason,
  type BucketSourceDeps,
} from './bucket-source.js';

/**
 * Fails a batch whose instance Freeway may not use any more. It isn't an answer
 * of a provider, and its text can hold the name of an instance, so nobody may
 * read a status or a passing fault out of it. `code` says it instead.
 */
export class FreewayLeftOutError extends Error {
  constructor(
    message: string,
    /** The instance it is about. */
    readonly moduleId: string,
    /** What the log names as the reason, in the words it has for translations. */
    readonly reason?: ControlledFailureReason,
    /** All that a notification gets to know. */
    readonly code: FailureCode = reason ? controlledFailureCode(reason) : 'unknown',
  ) {
    super(message);
    this.name = 'FreewayLeftOutError';
  }
}

const andNoOther = (why: string): string => `${why}, and Freeway has no other provider it can use.`;

export const offInProjectMessage = (name: string): string =>
  andNoOther(`${name} is switched off in this project`);

const isSwitchedOff = (name: string): string => `${name} is switched off`;
const hasNoKey = (name: string): string => `${name} has no key`;

const WHY: Record<FreewayLeftOutReason, (name: string) => string> = {
  locked: () => 'The vault is locked',
  'instance-gone': (name) => `${name} no longer exists`,
  'instance-off': isSwitchedOff,
  off: isSwitchedOff,
  'instance-no-key': hasNoKey,
  'no-key': hasNoKey,
  'own-key-elsewhere': (name) => `Freeway only uses the key of ${name} if that instance is chosen`,
  billed: (name) => `The key of ${name} is billed`,
  rejected: (name) => `The key of ${name} was rejected`,
};

/**
 * Why `from` can't send any more. What is wrong with the instance itself comes
 * first, because the rule can name another one: without the key of the first
 * instance, the next one in line is the reason it gives.
 */
export async function freewayLeftOutError(
  from: { bucketKey: string; moduleId: string },
  how: {
    deps: BucketSourceDeps;
    /** The same with only the workspace's own switches. */
    workspaceDeps: BucketSourceDeps;
    nameOf: (moduleId: string) => string;
    /** What the provider said when it refused the key of `from` in this run. */
    refusal?: string;
  },
): Promise<FreewayLeftOutError> {
  const { deps, workspaceDeps, nameOf, refusal } = how;
  const baseModuleId = freewayBucketBaseModuleId(from.bucketKey);
  const [provider] = await loadFreewayPicks(deps, baseModuleId);
  if (provider?.disabled) {
    return new FreewayLeftOutError(
      `free-tier provider ${baseModuleId} was disabled for Freeway while this run was in progress and this batch cannot move to another free-tier bucket`,
      from.moduleId,
      'freeway-no-buckets',
      'module-disabled',
    );
  }

  const own = await ownLeftOutReason(from.bucketKey, from.moduleId, deps);
  const pick = provider?.pick ?? {};
  const leftOut = own ?? pick.leftOut;
  const moduleId = own === undefined ? (pick.moduleId ?? from.moduleId) : from.moduleId;
  const name = nameOf(moduleId);

  if (leftOut === undefined) {
    const why =
      moduleId === from.moduleId
        ? `The key or the switches of ${name} changed too often while this batch was going on.`
        : `Freeway uses ${name} instead of ${nameOf(from.moduleId)} now, but this batch can't go on there.`;
    return new FreewayLeftOutError(why, moduleId);
  }
  if (leftOut === 'rejected') {
    const said = moduleId === from.moduleId ? refusal : undefined;
    const message = said ?? andNoOther(WHY.rejected(name));
    return new FreewayLeftOutError(message, moduleId, 'freeway-bad-credentials');
  }
  const isOff = leftOut === 'instance-off' || leftOut === 'off';
  if (
    isOff &&
    (await ownLeftOutReason(from.bucketKey, moduleId, workspaceDeps)) !== 'instance-off'
  ) {
    return new FreewayLeftOutError(offInProjectMessage(name), moduleId, 'freeway-off-in-project');
  }
  return new FreewayLeftOutError(
    andNoOther(WHY[leftOut](name)),
    moduleId,
    'freeway-no-buckets',
    // Only a switch can be turned on again. A key that is billed or gone is no switch.
    isOff ? 'module-disabled' : undefined,
  );
}
