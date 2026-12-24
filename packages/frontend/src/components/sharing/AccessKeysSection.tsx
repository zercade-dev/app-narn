import { useTranslation } from 'react-i18next';
import { cn, relativeTime } from '@/lib/utils';
import type { AccessKey } from '../../lib/collab-api.js';
import { languageName } from '../../lib/log-presentation/registry.js';
import { formatEnd } from '../../lib/project-display.js';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';

/** What matters most about a key right now. */
function stateOf({ endReason, lockedAt, linkEndsAt }: AccessKey) {
  if (endReason) return endReason;
  if (lockedAt) return 'locked';
  if (linkEndsAt === null) return 'inUse';
  return Date.parse(linkEndsAt) > Date.now() ? 'notOpened' : 'linkTooOld';
}

/** The server notes that a key has expired only some time later. */
const endOf = ({ endReason, endedAt, expiresAt }: AccessKey): string =>
  endReason === 'expired' ? expiresAt : (endedAt ?? expiresAt);

interface AccessKeysSectionProps {
  readonly accessKeys: AccessKey[];
  readonly onNewLink: (accessKey: AccessKey) => void;
  readonly onChangeEnd: (accessKey: AccessKey) => void;
  readonly onEnd: (accessKey: AccessKey) => void;
  /** For a key that is over. */
  readonly onNewKey: (accessKey: AccessKey) => void;
}

export function AccessKeysSection({
  accessKeys,
  onNewLink,
  onChangeEnd,
  onEnd,
  onNewKey,
}: AccessKeysSectionProps) {
  const { t } = useTranslation('collab');
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('accessKeys.title')}</CardTitle>
        <CardDescription>{t('accessKeys.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table data-testid="access-keys-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('accessKeys.create.name')}</TableHead>
              <TableHead>{t('invites.columnStatus')}</TableHead>
              <TableHead>{t('accessKeys.columnEnds')}</TableHead>
              <TableHead className="text-right">{t('sharing.columnActions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {accessKeys.map((accessKey) => {
              const { id, name, languages, linkEndsAt, lastUsedAt, endReason } = accessKey;
              const state = stateOf(accessKey);
              return (
                <TableRow
                  key={id}
                  data-testid={`access-key-row-${id}`}
                  className={cn(endReason && 'text-muted-foreground')}
                >
                  <TableCell className="whitespace-normal">
                    <p className="font-medium break-words">{name}</p>
                    <p className="text-xs text-muted-foreground">
                      {languages.map(languageName).join(', ')}
                    </p>
                  </TableCell>
                  <TableCell className="whitespace-normal" data-testid={`access-key-state-${id}`}>
                    <p>{t(`accessKeys.state.${state}`)}</p>
                    {!endReason && (
                      <p className="text-xs text-muted-foreground">
                        {t(`accessKeys.about.${state}`, {
                          date: linkEndsAt && formatEnd(linkEndsAt),
                          time: lastUsedAt && relativeTime(new Date(lastUsedAt)),
                        })}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>{formatEnd(endOf(accessKey))}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap justify-end gap-2">
                      {!endReason && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onNewLink(accessKey)}
                            data-testid={`access-key-new-link-${id}`}
                          >
                            {t('accessKeys.newLink.action')}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onChangeEnd(accessKey)}
                            data-testid={`access-key-change-end-${id}`}
                          >
                            {t('accessKeys.changeEnd.action')}
                          </Button>
                        </>
                      )}
                      {/* One button for both, so that it keeps the focus when the access ends. */}
                      <Button
                        size="sm"
                        variant={endReason ? 'outline' : 'ghost'}
                        className={cn(!endReason && 'text-destructive hover:text-destructive')}
                        onClick={() => (endReason ? onNewKey : onEnd)(accessKey)}
                        data-testid={`access-key-${endReason ? 'again' : 'end'}-${id}`}
                      >
                        {t(endReason ? 'accessKeys.create.again' : 'accessKeys.endAccess.action')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
