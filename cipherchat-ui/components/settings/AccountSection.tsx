import { Card, InfoRow, ToggleRow } from './ui';
import type { Profile } from '@/lib/mockData';
import type { BoolPref, Prefs } from '@/lib/settings';

export type AccountInfo = {
  email: string;
  userId: string;
  memberSince: string;
  keyCreated: string;
};

// Account: security notifications + account info + sign out.
export default function AccountSection({
  profile,
  account,
  prefs,
  toggle,
  onSignOut,
}: {
  profile: Profile;
  account: AccountInfo;
  prefs: Prefs;
  toggle: (k: BoolPref) => void;
  onSignOut?: () => void;
}) {
  return (
    <>
      <Card title="Security notifications">
        <ToggleRow
          id="sec-notif"
          title="Show security notifications on this computer"
          description="Get an alert in the chat when a contact's identity key changes — for example after they reinstall, or if someone is trying to sit in the middle."
          checked={prefs.securityNotifications}
          onChange={() => toggle('securityNotifications')}
        />
        <div className="rounded-[10px] bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
          Messages and calls stay end-to-end encrypted. Only you and the person you talk to can read them — not the server, not the CipherChat team.
        </div>
      </Card>

      <Card title="Account info">
        <div className="flex flex-col">
          <InfoRow label="Name" value={profile.name || '—'} />
          <InfoRow label="Username" value={`@${profile.username}`} />
          <InfoRow label="Email" value={account.email} />
          <InfoRow label="Member since" value={account.memberSince} />
          <InfoRow label="Identity key created" value={account.keyCreated} />
          <InfoRow label="User ID" value={account.userId} mono />
        </div>
      </Card>

      <div className="flex flex-col gap-2 sm:flex-row">
        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            className="h-11 flex-1 rounded-[10px] border border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50"
          >
            Sign out
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            const summary = JSON.stringify({ profile, account }, null, 2);
            const blob = new Blob([summary], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'cipherchat-account-info.json';
            a.click();
            URL.revokeObjectURL(url);
          }}
          className="h-11 flex-1 rounded-[10px] border border-slate-300 bg-white text-sm font-semibold hover:bg-slate-50"
        >
          Export account info
        </button>
      </div>
    </>
  );
}
