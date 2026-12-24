import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_ACTIVE_API_KEYS } from '@zercade-dev/narn-shared';
import { ApiError } from '../../hooks/use-api.js';
import { errorMessage } from '../../lib/utils.js';

/** What to say when a request fails, for the thing it is about being gone and for the rest. */
interface ProblemTexts {
  404?: string;
  other: string;
}

/** Sends a request about a key, and puts what goes wrong into words. */
export function useKeyRequest() {
  const { t } = useTranslation('connect');
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const explain = (err: unknown, texts: ProblemTexts): string => {
    const status = err instanceof ApiError ? err.status : undefined;
    if (status === 409) return t('problem.tooMany', { count: MAX_ACTIVE_API_KEYS });
    if (status === 404 && texts[404]) return texts[404];
    return errorMessage(err, texts.other, t);
  };

  /** Whether it worked. */
  const send = async (request: () => Promise<void>, texts: ProblemTexts): Promise<boolean> => {
    setIsBusy(true);
    setProblem(null);
    try {
      await request();
      return true;
    } catch (err) {
      setProblem(explain(err, texts));
      return false;
    } finally {
      setIsBusy(false);
    }
  };

  return { send, isBusy, problem, setProblem };
}
