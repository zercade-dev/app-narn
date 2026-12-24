import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../hooks/use-api.js';
import { errorMessage } from '../../lib/utils.js';

/** Everything the server can answer about the web version. Each has a text of its own. */
const PROBLEMS = [
  'offline',
  'blocked',
  'outdated',
  'not-connected',
  'key-refused',
  'project-not-found',
  'too-many-requests',
  'failed',
  'not-a-link',
  'not-encrypted',
] as const;

/** Sends a request about the web version, and puts what goes wrong into words. */
export function useWebRequest() {
  const { t } = useTranslation('connect');
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const explain = (err: unknown): string => {
    const known = PROBLEMS.find((one) => err instanceof ApiError && err.message === one);
    return known ? t(`problem.${known}`) : errorMessage(err, t('problem.failed'), t);
  };

  /** Whether it worked. */
  const send = async (request: () => Promise<void>): Promise<boolean> => {
    setIsBusy(true);
    setProblem(null);
    try {
      await request();
      return true;
    } catch (err) {
      setProblem(explain(err));
      return false;
    } finally {
      setIsBusy(false);
    }
  };

  return { send, isBusy, problem };
}
