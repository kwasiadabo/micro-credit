import { useState } from 'react';
import { PASSWORD_HINT, passwordProblem } from '@mc/shared';
import { api, tokenStore } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { Button, Field, Input, Modal } from './ui.jsx';

/** Change your own password. Other devices are signed out; this one keeps working with a fresh token. */
export default function ChangePasswordModal({ open, onClose }) {
  const { user } = useAuth();
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const problem = f.newPassword ? passwordProblem(f.newPassword, { email: user?.email }) : null;
  const mismatch = f.confirm && f.confirm !== f.newPassword;
  const act = useAction(() => api.post('/auth/change-password', { currentPassword: f.currentPassword, newPassword: f.newPassword }), {
    success: 'Password changed. Other devices have been signed out.',
    onSuccess: ({ token }) => {
      // Keep the same storage choice (remembered or this-tab-only) for the new token.
      let remembered = false;
      try {
        remembered = !!localStorage.getItem('mc.token');
      } catch {
        /* storage blocked */
      }
      tokenStore.set(token, { remember: remembered });
      setF({ currentPassword: '', newPassword: '', confirm: '' });
      onClose();
    },
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Change password"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={act.isPending} disabled={!f.currentPassword || !f.newPassword || !!problem || mismatch || f.confirm !== f.newPassword} onClick={() => act.mutate()}>Change password</Button></>}
    >
      <div className="space-y-3">
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} /></Field>
        <Field label="New password" hint={PASSWORD_HINT} error={problem}><Input type="password" autoComplete="new-password" value={f.newPassword} onChange={set('newPassword')} /></Field>
        <Field label="Confirm new password" error={mismatch ? 'Passwords do not match' : null}><Input type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} /></Field>
      </div>
    </Modal>
  );
}
