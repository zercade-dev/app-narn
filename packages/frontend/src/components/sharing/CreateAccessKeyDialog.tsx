import { useId, useState, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { KEY_NAME_PATTERN } from '@zercade-dev/narn-shared';
import { createAccessKey, type AccessKey, type NewAccessKey } from '../../lib/collab-api.js';
import { useProjectStore } from '../../stores/project-store.js';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { DEFAULT_END, hoursFromNow } from './access-end.js';
import { EndField } from './EndField.js';
import { LanguageChecks } from './LanguageChecks.js';
import { useAccessKeyRequest } from './use-access-key-request.js';

const MAX_NAME_LENGTH = 50;

interface CreateAccessKeyDialogProps {
  readonly projectId: string;
  /** The ones somebody can be allowed to edit. */
  readonly languages: string[];
  /** A key that is over, to give the same person a new one. */
  readonly previous: AccessKey | undefined;
  /** The project has had no access key so far. */
  readonly isFirst: boolean;
  readonly reload: () => void;
  /** `recordEdits`: the owner also wants manual edits to be recorded from now on. */
  readonly onCreated: (created: NewAccessKey, recordEdits: boolean) => void;
  readonly onClose: () => void;
}

/** Asks who gets an access key, and for what. */
export function CreateAccessKeyDialog({
  projectId,
  languages,
  previous,
  isFirst,
  reload,
  onCreated,
  onClose,
}: CreateAccessKeyDialogProps) {
  const { t } = useTranslation('collab');
  const id = useId();
  const recordsEdits = useProjectStore((s) =>
    s.projects.some((project) => project.id === projectId && project.manualEditAuditEnabled),
  );
  const [name, setName] = useState(previous?.name ?? '');
  const [chosen, setChosen] = useState(
    languages.filter((code) => languages.length === 1 || previous?.languages.includes(code)),
  );
  const [end, setEnd] = useState(DEFAULT_END);
  // Suggested only once, because after that the owner has decided.
  const [chosenRecord, setChosenRecord] = useState<boolean>();
  const wantsRecord = chosenRecord ?? isFirst;
  const { send, isBusy, problem, setProblem } = useAccessKeyRequest(reload);

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    const expiresInHours = hoursFromNow(end);
    if (!KEY_NAME_PATTERN.test(name.trim())) {
      setProblem(t('accessKeys.problem.name'));
    } else if (chosen.length === 0) {
      setProblem(t('accessKeys.problem.languages'));
    } else if (expiresInHours === undefined) {
      setProblem(t('accessKeys.problem.day'));
    } else {
      void send(async () => {
        const request = { name: name.trim(), languages: chosen, expiresInHours };
        onCreated(await createAccessKey(projectId, request), wantsRecord && !recordsEdits);
      });
    }
  };

  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!isBusy) onClose();
      }}
    >
      <DialogContent data-testid="create-access-key-dialog">
        {/* The browser's own messages about the day would be in another style and language. */}
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('accessKeys.create.title')}</DialogTitle>
            <DialogDescription>{t('accessKeys.create.description')}</DialogDescription>
          </DialogHeader>
          <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1 pb-1">
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-name`}>{t('accessKeys.create.name')}</Label>
              <Input
                id={`${id}-name`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={MAX_NAME_LENGTH}
                autoComplete="off"
                aria-describedby={`${id}-name-hint`}
                data-testid="create-access-key-name"
              />
              <p id={`${id}-name-hint`} className="text-xs text-muted-foreground">
                {t('accessKeys.create.nameHint')}
              </p>
            </div>
            <fieldset>
              <legend className="mb-1.5 font-medium">{t('accessKeys.create.languages')}</legend>
              {languages.length > 0 ? (
                <LanguageChecks
                  of="new"
                  languages={languages}
                  chosen={chosen}
                  onChange={setChosen}
                />
              ) : (
                <p className="text-muted-foreground">{t('accessKeys.create.noLanguages')}</p>
              )}
            </fieldset>
            <EndField end={end} onChange={setEnd} />
            {!recordsEdits && (
              <div className="space-y-1.5">
                <span className="flex items-center gap-2">
                  <Checkbox
                    id={`${id}-record`}
                    checked={wantsRecord}
                    onCheckedChange={setChosenRecord}
                    aria-describedby={`${id}-record-hint`}
                    data-testid="create-access-key-record"
                  />
                  <Label htmlFor={`${id}-record`} className="font-normal">
                    {t('accessKeys.create.record')}
                  </Label>
                </span>
                <p id={`${id}-record-hint`} className="pl-6 text-xs text-muted-foreground">
                  {t('accessKeys.create.recordHint')}
                </p>
              </div>
            )}
          </div>
          {problem && (
            <p role="alert" className="text-destructive">
              {problem}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isBusy}
              data-testid="create-access-key-cancel"
            >
              {t('common:cancel')}
            </Button>
            <Button
              type="submit"
              disabled={isBusy || languages.length === 0}
              data-testid="create-access-key-submit"
            >
              {isBusy ? t('accessKeys.create.busy') : t('accessKeys.create.action')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
