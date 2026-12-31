/** Changes the password of the vault. It has nothing to do with the keys above it. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/lib/toast';
import { getPasswordPolicyMessages, translatePolicyMessage } from '../../lib/password-policy.js';
import { useVaultStore } from '../../stores/vault-store.js';
import { useVaultEditorStore } from './vault-editor-store.js';

export function ChangePassword() {
  const { t } = useTranslation('vault');
  const changePassword = useVaultStore((s) => s.changePassword);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [currentPasswordVal, setCurrentPasswordVal] = useState('');
  const [newPasswordVal, setNewPasswordVal] = useState('');
  const [confirmPasswordVal, setConfirmPasswordVal] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [changePasswordError, setChangePasswordError] = useState<string | null>(null);

  const isTyped =
    changePasswordOpen && `${currentPasswordVal}${newPasswordVal}${confirmPasswordVal}` !== '';
  useEffect(() => {
    useVaultEditorStore.getState().noteNewPassword(isTyped);
  }, [isTyped]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePasswordError(null);
    if (!currentPasswordVal.trim() || !newPasswordVal.trim()) {
      setChangePasswordError(t('changePasswordFieldsRequired'));
      return;
    }
    if (newPasswordVal !== confirmPasswordVal) {
      setChangePasswordError(t('changePasswordMismatch'));
      return;
    }
    setChangingPassword(true);
    try {
      await changePassword(currentPasswordVal, newPasswordVal);
      toast.success(t('changePasswordSuccess'));
      setChangePasswordOpen(false);
      setCurrentPasswordVal('');
      setNewPasswordVal('');
      setConfirmPasswordVal('');
    } catch (err) {
      const policyMessages = getPasswordPolicyMessages(err);
      setChangePasswordError(
        policyMessages
          ? `${t('errorPasswordPolicy')} ${policyMessages
              .map((m) => translatePolicyMessage(t, m))
              .join(' · ')}`
          : (err as Error).message,
      );
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div className="px-4 pb-4 border-t pt-4 space-y-2">
      {changePasswordOpen ? (
        <form
          onSubmit={handleChangePassword}
          className="space-y-3"
          data-testid="vault-change-password-form"
        >
          <p className="text-sm font-medium">{t('changePasswordTitle')}</p>
          <div className="space-y-1.5">
            <Label htmlFor="vault-current-password">{t('changePasswordCurrentLabel')}</Label>
            <Input
              id="vault-current-password"
              data-testid="vault-current-password"
              type="password"
              autoComplete="current-password"
              value={currentPasswordVal}
              onChange={(e) => setCurrentPasswordVal(e.target.value)}
              disabled={changingPassword}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vault-new-password">{t('changePasswordNewLabel')}</Label>
            <Input
              id="vault-new-password"
              data-testid="vault-new-password"
              type="password"
              autoComplete="new-password"
              value={newPasswordVal}
              onChange={(e) => setNewPasswordVal(e.target.value)}
              disabled={changingPassword}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vault-confirm-password">{t('changePasswordConfirmLabel')}</Label>
            <Input
              id="vault-confirm-password"
              data-testid="vault-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPasswordVal}
              onChange={(e) => setConfirmPasswordVal(e.target.value)}
              disabled={changingPassword}
            />
          </div>
          {changePasswordError && (
            <div
              className="text-sm text-destructive"
              role="alert"
              data-testid="vault-change-password-error"
            >
              {changePasswordError}
            </div>
          )}
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setChangePasswordOpen(false);
                setChangePasswordError(null);
              }}
              disabled={changingPassword}
              data-testid="vault-change-password-cancel"
            >
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={changingPassword}
              data-testid="vault-change-password-submit"
            >
              {changingPassword ? t('working') : t('changePasswordSubmit')}
            </Button>
          </div>
        </form>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setChangePasswordOpen(true)}
          data-testid="vault-change-password-toggle"
        >
          {t('changePasswordButton')}
        </Button>
      )}
    </div>
  );
}
