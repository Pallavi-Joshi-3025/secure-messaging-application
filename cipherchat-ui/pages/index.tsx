// SCREEN 1 — Home / Sign in
import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import AppShell from '@/components/AppShell';
import Logo from '@/components/Logo';
import { AlertIcon, LockIcon } from '@/components/Icons';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';
import { ensureLocalIdentity } from '@/lib/cryptoClient';

export default function SignIn() {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const configured = isSupabaseConfigured();

  useEffect(() => {
    if (!configured) return;
    const supabase = getSupabase();
    supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user) {
        router.replace('/chats');
      }
    });
  }, [configured, router]);

  async function syncIdentityAndProfile(userId: string, userEmail: string, nameHint?: string) {
    const supabase = getSupabase();
    const { identity } = await ensureLocalIdentity(userId);
    const cleanName = (nameHint || userEmail.split('@')[0] || 'User').trim();
    const username = cleanName.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'user';

    const { data: existing } = await supabase
      .from('profiles')
      .select('id, identity_public_key')
      .eq('id', userId)
      .maybeSingle();

    if (!existing) {
      const { error: insertErr } = await supabase.from('profiles').insert({
        id: userId,
        email: userEmail.toLowerCase(),
        display_name: cleanName,
        username,
        identity_public_key: identity.publicKeyBase64,
        identity_fingerprint: identity.fingerprint,
        key_created_at: new Date().toISOString(),
      });
      if (insertErr) throw insertErr;
    } else if (!existing.identity_public_key) {
      const { error: updateErr } = await supabase
        .from('profiles')
        .update({
          identity_public_key: identity.publicKeyBase64,
          identity_fingerprint: identity.fingerprint,
          key_created_at: new Date().toISOString(),
        })
        .eq('id', userId);
      if (updateErr) throw updateErr;
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!configured) {
      setError('Supabase is not configured. Copy .env.example to .env.local and add your Supabase URL and anon key.');
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError('Please enter both email and password.');
      return;
    }

    setLoading(true);
    try {
      const supabase = getSupabase();
      if (mode === 'signup') {
        const cleanName = displayName.trim() || trimmedEmail.split('@')[0];
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: { display_name: cleanName },
          },
        });
        if (signUpErr) throw signUpErr;

        if (!data.session || !data.user) {
          setNotice('Account created. Check your email to confirm your address, then sign in.');
          setMode('signin');
          return;
        }
        await syncIdentityAndProfile(data.user.id, trimmedEmail, cleanName);
        router.push('/chats');
      } else {
        const { data, error: signInErr } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (signInErr) throw signInErr;
        if (!data.user) throw new Error('Sign-in succeeded but no user record was returned.');

        const metaName =
          typeof data.user.user_metadata?.display_name === 'string'
            ? data.user.user_metadata.display_name
            : undefined;
        await syncIdentityAndProfile(data.user.id, data.user.email ?? trimmedEmail, metaName);
        router.push('/chats');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  const tab = (active: boolean) =>
    `h-11 flex-1 rounded-[9px] text-[15px] transition ${active ? 'bg-white font-semibold text-ink shadow-sm' : 'font-medium text-slate-600'}`;

  return (
    <AppShell title={mode === 'signin' ? 'Sign in' : 'Create account'}>
      <main className="flex flex-1 flex-col gap-6 px-7 pb-8 pt-16">
        <div className="flex flex-col items-center gap-3.5 text-center">
          <Logo />
          <h1 className="font-display text-3xl font-bold">CipherChat</h1>
          <p className="text-[15px] leading-relaxed text-slate-600">
            Messages are encrypted in your browser. The server only ever sees ciphertext.
          </p>
        </div>

        {!configured && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900">
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong>Setup required:</strong> Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
              <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to <code>cipherchat-ui/.env.local</code> and run{' '}
              <code>supabase/schema.sql</code>.
            </div>
          </div>
        )}

        <div className="flex rounded-xl bg-slate-200 p-1" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'signin'} className={tab(mode === 'signin')} onClick={() => { setMode('signin'); setError(null); }}>
            Sign in
          </button>
          <button type="button" role="tab" aria-selected={mode === 'signup'} className={tab(mode === 'signup')} onClick={() => { setMode('signup'); setError(null); }}>
            Create account
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm text-red-900">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-xl border border-primary/30 bg-primary-soft px-3.5 py-2.5 text-sm text-primary-dark">
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {mode === 'signup' && (
            <Field id="name" label="Display name" type="text" placeholder="Alice" value={displayName} onChange={setDisplayName} />
          )}
          <Field id="email" label="Email" type="email" placeholder="you@concordia.ca" value={email} onChange={setEmail} />
          <Field id="password" label="Password" type="password" placeholder="••••••••" value={password} onChange={setPassword} />
          <button
            type="submit"
            disabled={loading}
            className="mt-2 h-[50px] rounded-xl bg-primary text-base font-semibold text-white hover:bg-primary-dark disabled:opacity-60"
          >
            {loading ? 'Working…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <div className="mt-auto flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
          <LockIcon className="h-5 w-5 shrink-0 text-primary" />
          <p className="text-[13px] leading-relaxed text-slate-700">
            On first sign-in your identity keys (Ed25519) are generated on this device. Your private key never leaves the browser.
          </p>
        </div>
      </main>
    </AppShell>
  );
}

function Field(props: { id: string; label: string; type: string; placeholder: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={props.id} className="text-sm font-medium">{props.label}</label>
      <input
        id={props.id}
        type={props.type}
        placeholder={props.placeholder}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="h-12 rounded-[10px] border border-slate-300 bg-white px-3.5 text-[15px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
      />
    </div>
  );
}
