// Privacy — WhatsApp-style list with sub-pages.
import { useState } from 'react';
import { EyeIcon } from '../Icons';
import { Card, LinkRow, ListGroup, RowBox, SectionBody, SectionHeader, ToggleRow } from './ui';
import type { Contact } from '@/lib/mockData';
import { BoolPref, Prefs, Visibility, visibilityLabels } from '@/lib/settings';

type Sub = null | 'lastSeen' | 'profilePhoto' | 'myKey' | 'verify';

const subTitles: Record<Exclude<Sub, null>, string> = {
  lastSeen: 'Last seen and online',
  profilePhoto: 'Profile picture',
  myKey: 'Identity key fingerprint',
  verify: 'Verify contacts',
};

export default function PrivacySection({
  onBack,
  myFingerprint,
  contacts,
  verified,
  onVerifyContact,
  prefs,
  toggle,
  setPref,
}: {
  onBack: () => void;
  myFingerprint: string;
  contacts: Contact[];
  verified: Record<string, boolean>;
  onVerifyContact: (id: string, confirm: boolean) => void | Promise<void>;
  prefs: Prefs;
  toggle: (k: BoolPref) => void;
  setPref: <K extends keyof Prefs>(k: K, v: Prefs[K]) => void;
}) {
  const [sub, setSub] = useState<Sub>(null);
  const notVerified = contacts.filter((c) => !verified[c.id]).length;

  // ----- Sub-pages -----
  if (sub) {
    return (
      <section className="flex h-full min-w-0 flex-1 flex-col" aria-label={subTitles[sub]}>
        <SectionHeader title={subTitles[sub]} onBack={() => setSub(null)} alwaysShowBack backLabel="Back to privacy" />
        <SectionBody>
          {sub === 'lastSeen' && (
            <VisibilityPicker
              question="Who can see my last seen and online"
              value={prefs.lastSeen}
              onChange={(v) => setPref('lastSeen', v)}
              note="If you don't share your last seen and online, you won't be able to see other people's."
            />
          )}
          {sub === 'profilePhoto' && (
            <VisibilityPicker
              question="Who can see my profile picture"
              value={prefs.profilePhoto}
              onChange={(v) => setPref('profilePhoto', v)}
            />
          )}
          {sub === 'myKey' && <MyKeyPage fingerprint={myFingerprint} />}
          {sub === 'verify' && (
            <VerifyPage
              contacts={contacts}
              verified={verified}
              onVerifyContact={onVerifyContact}
            />
          )}
        </SectionBody>
      </section>
    );
  }

  // ----- Main privacy list -----
  return (
    <section className="flex h-full min-w-0 flex-1 flex-col" aria-label="Privacy">
      <SectionHeader title="Privacy" onBack={onBack} />
      <SectionBody>
        <ListGroup heading="Who can see my personal info">
          <LinkRow title="Last seen and online" value={visibilityLabels[prefs.lastSeen]} onClick={() => setSub('lastSeen')} />
          <LinkRow title="Profile picture" value={visibilityLabels[prefs.profilePhoto]} onClick={() => setSub('profilePhoto')} />
          <RowBox>
            <ToggleRow
              id="read-receipts"
              variant="list"
              title="Read receipts"
              description="If turned off, you won't send or receive read receipts."
              checked={prefs.readReceipts}
              onChange={() => toggle('readReceipts')}
            />
          </RowBox>
        </ListGroup>

        <ListGroup heading="Encryption and keys">
          <LinkRow title="Identity key fingerprint" value="Tap to view" onClick={() => setSub('myKey')} />
          <LinkRow
            title="Verify contacts"
            value={
              contacts.length === 0
                ? 'No contacts yet'
                : notVerified === 0
                ? 'All contacts verified'
                : `${notVerified} contact${notVerified > 1 ? 's' : ''} not verified`
            }
            valueTone={notVerified === 0 ? 'ok' : 'warn'}
            onClick={() => setSub('verify')}
          />
          <RowBox>
            <ToggleRow
              id="lab-mode"
              variant="list"
              tone="warn"
              title="Lab test mode"
              description="Indicator only: live Supabase chats always enforce Ed25519 signatures. Use crypto-dev/demo for unauthenticated MITM experiments."
              checked={prefs.labMode}
              onChange={() => toggle('labMode')}
            />
            {prefs.labMode && (
              <div className="mt-3 rounded-[10px] border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                Live chat remains Ed25519-authenticated per protocol policy. Run <code>npm test</code> or <code>npm run browser-demo</code> inside <code>crypto-dev/</code> for the unauthenticated MITM lab demo.
              </div>
            )}
          </RowBox>
        </ListGroup>
      </SectionBody>
    </section>
  );
}

function VisibilityPicker({ question, value, onChange, note }: { question: string; value: Visibility; onChange: (v: Visibility) => void; note?: string }) {
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 px-1 text-sm font-semibold text-slate-600">{question}</legend>
        <div className="divide-y divide-slate-100 overflow-hidden rounded-[14px] border border-slate-200 bg-white">
          {(Object.keys(visibilityLabels) as Visibility[]).map((v) => (
            <label key={v} className="flex cursor-pointer items-center gap-3 px-4 py-3.5 hover:bg-slate-50">
              <input
                type="radio"
                name={question}
                value={v}
                checked={value === v}
                onChange={() => onChange(v)}
                className="h-5 w-5 accent-primary"
              />
              <span className="text-[15px]">{visibilityLabels[v]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {note && <p className="px-1 text-xs leading-relaxed text-slate-600">{note}</p>}
    </>
  );
}

function MyKeyPage({ fingerprint }: { fingerprint: string }) {
  const [revealed, setRevealed] = useState(false);

  return (
    <Card
      title="Your identity key fingerprint"
      right={<RevealButton label="your fingerprint" revealed={revealed} onToggle={() => setRevealed((r) => !r)} />}
    >
      <Fingerprint value={fingerprint || 'Not generated yet'} revealed={revealed} />
      <p className="text-xs leading-relaxed text-slate-600">
        Read this to your contact over a trusted channel (in person or a call). If both sides match, nobody is in the middle.
      </p>
    </Card>
  );
}

function VerifyPage({
  contacts,
  verified,
  onVerifyContact,
}: {
  contacts: Contact[];
  verified: Record<string, boolean>;
  onVerifyContact: (id: string, confirm: boolean) => void | Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState(contacts[0]?.id ?? '');
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);

  if (contacts.length === 0) {
    return (
      <Card title="Verify a contact">
        <p className="text-sm text-slate-600">Start a chat with a contact first to verify their Ed25519 fingerprint.</p>
      </Card>
    );
  }

  const contact = contacts.find((c) => c.id === selectedId) ?? contacts[0];
  const isVerified = !!verified[contact.id];

  async function handleToggle() {
    setBusy(true);
    try {
      await onVerifyContact(contact.id, !isVerified);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Verify a contact"
      right={
        <span className={`text-xs font-semibold ${isVerified ? 'text-primary' : 'text-warn'}`}>
          {contact.keyChanged ? 'Key changed!' : isVerified ? 'Verified' : 'Not verified'}
        </span>
      }
    >
      <label htmlFor="contact" className="sr-only">Contact</label>
      <select
        id="contact"
        value={contact.id}
        onChange={(e) => {
          setSelectedId(e.target.value);
          setRevealed(false);
        }}
        className="h-11 rounded-[10px] border border-slate-300 bg-white px-3 text-sm"
      >
        {contacts.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} ({c.email}){verified[c.id] ? '' : ' (not verified)'}
          </option>
        ))}
      </select>

      {contact.keyChanged && (
        <div className="rounded-[10px] border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900">
          Warning: {contact.name}&rsquo;s public key changed since you last pinned it. Re-verify their fingerprint out-of-band before trusting new sessions.
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="text-xs text-slate-600">{contact.name}&rsquo;s fingerprint</span>
        <RevealButton label={`${contact.name}'s fingerprint`} revealed={revealed} onToggle={() => setRevealed((r) => !r)} />
      </div>
      <Fingerprint value={contact.fingerprint || 'Unavailable'} revealed={revealed} />
      <button
        type="button"
        disabled={busy || !contact.publicKeyBase64}
        onClick={handleToggle}
        className={`h-11 rounded-[10px] text-sm font-semibold disabled:opacity-50 ${
          isVerified ? 'bg-primary-soft text-primary-dark' : 'bg-primary text-white hover:bg-primary-dark'
        }`}
      >
        {busy
          ? 'Updating trust store…'
          : isVerified
          ? 'Verified ✓ (tap to remove pin)'
          : 'Fingerprints match — mark verified'}
      </button>
    </Card>
  );
}

function Fingerprint({ value, revealed }: { value: string; revealed: boolean }) {
  const groups = value.split(/\s+/).filter(Boolean);
  return (
    <div
      aria-label={revealed ? 'Identity fingerprint' : 'Fingerprint hidden'}
      className={`grid select-all grid-cols-4 gap-x-3 gap-y-1 rounded-[10px] bg-slate-50 px-3 py-2.5 font-mono text-[14px] tracking-wider ${
        revealed ? 'text-ink' : 'select-none text-slate-400'
      }`}
    >
      {groups.map((group, i) => (
        <span key={i}>{revealed ? group : '••••'}</span>
      ))}
    </div>
  );
}

function RevealButton({ label, revealed, onToggle }: { label: string; revealed: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={revealed ? `Hide ${label}` : `Show ${label}`}
      className="flex h-8 items-center gap-1.5 rounded-full border border-slate-300 px-3 text-xs font-semibold text-ink hover:bg-slate-50"
    >
      <EyeIcon />
      {revealed ? 'Hide' : 'Show'}
    </button>
  );
}
