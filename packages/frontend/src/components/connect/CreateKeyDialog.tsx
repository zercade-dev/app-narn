import { useEffect, useId, useState, type ComponentProps, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  API_KEY_DEFAULT_HOURS,
  API_KEY_NAME_MAX_LENGTH,
  KEY_NAME_PATTERN,
  type ApiKeyPermission,
  type CreateApiKeyResponse,
} from '@zercade-dev/narn-shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createApiKey } from '../../lib/api-keys.js';
import { useApiKeyStore } from '../../stores/api-key-store.js';
import { useProjectStore } from '../../stores/project-store.js';
import { KEY_ENDS } from './key-ends.js';
import { KeyEndSelect } from './KeyEndSelect.js';
import { NewKey } from './NewKey.js';
import { PERMISSIONS, togglePermission } from './permissions.js';
import { someNames, useKeyProjects } from './use-key-projects.js';
import { useKeyRequest } from './use-key-request.js';

/** The list with this one added, or without it if it was in there. */
const toggled = <T,>(list: readonly T[], one: T): T[] =>
  list.includes(one) ? list.filter((other) => other !== one) : [...list, one];

function Choice({ label, ...box }: ComponentProps<typeof Checkbox> & { readonly label: string }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} {...box} />
      <label htmlFor={id} className="min-w-0 break-words">
        {label}
      </label>
    </div>
  );
}

/**
 * Asks what a new key may do, then shows the key. Nobody can look it up later,
 * so once it is being made, only the button below it closes the dialog.
 */
function OpenDialog() {
  const { t } = useTranslation('connect');
  const id = useId();
  const loadKeys = useApiKeyStore((s) => s.load);
  const close = () => useApiKeyStore.getState().setIsCreating(false);
  const projects = useKeyProjects();
  const loadProjects = useProjectStore((s) => s.fetchProjects);
  const openProject = useProjectStore((s) => s.activeProjectId);
  const [name, setName] = useState('');
  const [permissions, setPermissions] = useState<ApiKeyPermission[]>([...PERMISSIONS]);
  const [isLimited, setIsLimited] = useState(false);
  const [chosen, setChosen] = useState<string[]>(openProject ? [openProject] : []);
  const [hours, setHours] = useState(API_KEY_DEFAULT_HOURS);
  const [created, setCreated] = useState<CreateApiKeyResponse | null>(null);
  const { send, isBusy, problem, setProblem } = useKeyRequest();

  const reached = isLimited ? projects.filter((project) => chosen.includes(project.id)) : projects;
  const shared = reached.filter((project) => project.isShared).map((project) => project.name);

  // People may have joined or shared a project since the app was opened.
  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (!KEY_NAME_PATTERN.test(name.trim())) {
      setProblem(t('problem.name'));
      return;
    }
    if (isLimited && reached.length === 0) {
      setProblem(t('problem.projects'));
      return;
    }
    const isDone = await send(
      async () =>
        setCreated(
          await createApiKey({
            name: name.trim(),
            permissions,
            projectIds: isLimited ? reached.map((project) => project.id) : null,
            expiresInHours: hours,
          }),
        ),
      { 404: t('problem.projectGone'), other: t('problem.create') },
    );
    void (isDone ? loadKeys() : loadProjects());
  };

  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!isBusy && !created) close();
      }}
    >
      <DialogContent className="max-w-2xl" showCloseButton={!created}>
        {created ? (
          <NewKey created={created} onDone={close} />
        ) : (
          <form
            onSubmit={(event) => void submit(event)}
            className="flex min-h-0 flex-1 flex-col gap-4"
          >
            <DialogHeader className="pr-8">
              <DialogTitle>{t('create.title')}</DialogTitle>
              <DialogDescription>{t('create.description')}</DialogDescription>
            </DialogHeader>
            <div className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1 pb-1">
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-name`}>{t('create.name')}</Label>
                <Input
                  id={`${id}-name`}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={API_KEY_NAME_MAX_LENGTH}
                  placeholder={t('create.namePlaceholder')}
                  autoComplete="off"
                  data-testid="create-key-name"
                />
              </div>

              <fieldset className="space-y-1.5">
                <legend className="mb-1.5 font-medium">{t('create.may')}</legend>
                <Choice
                  label={t('permissions.read')}
                  checked
                  disabled
                  data-testid="create-key-read"
                />
                {PERMISSIONS.map((permission) => (
                  <Choice
                    key={permission}
                    label={t(`permissions.${permission}`)}
                    checked={permissions.includes(permission)}
                    onCheckedChange={() =>
                      setPermissions(togglePermission(permissions, permission))
                    }
                    aria-describedby={permission === 'review' ? `${id}-review` : undefined}
                    data-testid={`create-key-${permission}`}
                  />
                ))}
                <p id={`${id}-review`} className="pl-6 text-xs text-muted-foreground">
                  {t('create.reviewHint')}
                </p>
              </fieldset>

              <fieldset className="space-y-1.5">
                <legend className="mb-1.5 font-medium">{t('create.projects')}</legend>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${id}-projects`}
                    checked={!isLimited}
                    onChange={() => setIsLimited(false)}
                    data-testid="create-key-all-projects"
                  />
                  {t('allProjects')}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${id}-projects`}
                    checked={isLimited}
                    disabled={projects.length === 0}
                    onChange={() => setIsLimited(true)}
                    data-testid="create-key-only-these"
                  />
                  {t('create.onlyThese')}
                </label>
                {isLimited && (
                  <>
                    <div className="max-h-40 space-y-1.5 overflow-y-auto py-1 pl-6">
                      {projects.map((project) => (
                        <Choice
                          key={project.id}
                          label={project.name}
                          checked={chosen.includes(project.id)}
                          onCheckedChange={() => setChosen(toggled(chosen, project.id))}
                          data-testid={`create-key-project-${project.id}`}
                        />
                      ))}
                    </div>
                    <p className="pl-6 text-xs text-muted-foreground">
                      {t('create.noNewProjects')}
                    </p>
                  </>
                )}
              </fieldset>

              {shared.length > 0 && (
                <p
                  className="rounded-md border border-dashed p-3 text-muted-foreground"
                  data-testid="create-key-shared"
                >
                  {t('create.shared', { projects: someNames(shared, t) })}
                </p>
              )}

              <KeyEndSelect ends={KEY_ENDS} hours={hours} onChange={setHours} />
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
                onClick={close}
                disabled={isBusy}
                data-testid="create-key-cancel"
              >
                {t('common:cancel')}
              </Button>
              <Button type="submit" disabled={isBusy} data-testid="create-key-submit">
                {isBusy ? t('create.busy') : t('create.submit')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Mounted in the app shell and not in the page, which goes away in a narrow
 * window and with the browser's Back button. The new key has to survive both.
 */
export function CreateKeyDialog() {
  const isOpen = useApiKeyStore((s) => s.isCreating);
  return isOpen && <OpenDialog />;
}
