import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CollabApiError } from '../../lib/collab-api.js';
import { errorMessage } from '../../lib/utils.js';

const REFUSALS: Record<string, string> = {
  project_full: 'accessKeys.problem.projectFull',
  // The forms check everything else before they send it.
  invalid_request: 'accessKeys.problem.languagesChanged',
  access_key_ended: 'accessKeys.problem.ended',
  access_key_not_found: 'accessKeys.problem.ended',
};

/** Sends a request about an access key, and puts what goes wrong into words. */
export function useAccessKeyRequest(reload: () => void) {
  const { t } = useTranslation('collab');
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async (request: () => Promise<void>): Promise<void> => {
    setIsBusy(true);
    setProblem(null);
    try {
      await request();
    } catch (err) {
      const isAnswer = err instanceof CollabApiError;
      const refusal = isAnswer ? REFUSALS[err.code] : undefined;
      const other = isAnswer ? 'accessKeys.problem.failed' : 'accessKeys.problem.noAnswer';
      setProblem(refusal ? t(refusal) : errorMessage(err, t(other), t));
    } finally {
      setIsBusy(false);
      // Also after a refusal, because then the list on the page was out of date.
      reload();
    }
  };

  return { send, isBusy, problem, setProblem };
}
