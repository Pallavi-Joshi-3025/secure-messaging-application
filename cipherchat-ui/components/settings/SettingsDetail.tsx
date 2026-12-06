import { FutureSection, SectionBody, SectionHeader } from './ui';
import ProfileSection from './ProfileSection';
import AccountSection, { type AccountInfo } from './AccountSection';
import PrivacySection from './PrivacySection';
import HelpSection from './HelpSection';
import type { Contact, Profile } from '@/lib/mockData';
import { BoolPref, Prefs, SectionId, sectionTitles } from '@/lib/settings';

// Right column for settings: shows the section picked in the menu.
export default function SettingsDetail(props: {
  section: SectionId;
  onBack: () => void;
  profile: Profile;
  onProfileChange: (p: Profile) => void;
  account: AccountInfo;
  myFingerprint: string;
  contacts: Contact[];
  prefs: Prefs;
  toggle: (k: BoolPref) => void;
  setPref: <K extends keyof Prefs>(k: K, v: Prefs[K]) => void;
  verified: Record<string, boolean>;
  onVerifyContact: (id: string, confirm: boolean) => void | Promise<void>;
  onSignOut?: () => void;
}) {
  const { section, prefs, toggle } = props;

  if (section === 'privacy') {
    return (
      <PrivacySection
        onBack={props.onBack}
        myFingerprint={props.myFingerprint}
        contacts={props.contacts}
        verified={props.verified}
        onVerifyContact={props.onVerifyContact}
        prefs={prefs}
        toggle={toggle}
        setPref={props.setPref}
      />
    );
  }

  return (
    <section className="flex h-full min-w-0 flex-1 flex-col" aria-label={sectionTitles[section]}>
      <SectionHeader title={sectionTitles[section]} onBack={props.onBack} />
      <SectionBody>
        {section === 'profile' && <ProfileSection profile={props.profile} onChange={props.onProfileChange} />}
        {section === 'account' && (
          <AccountSection
            profile={props.profile}
            account={props.account}
            prefs={prefs}
            toggle={toggle}
            onSignOut={props.onSignOut}
          />
        )}
        {(section === 'agents' || section === 'notifications') && <FutureSection />}
        {section === 'help' && <HelpSection />}
      </SectionBody>
    </section>
  );
}
