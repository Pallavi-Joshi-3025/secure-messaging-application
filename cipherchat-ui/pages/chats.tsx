// MAIN SCREEN — WhatsApp-style layout connected to Supabase + crypto-dev E2EE
import { useCallback, useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Sidebar, { View } from '@/components/Sidebar';
import ChatListPanel from '@/components/ChatListPanel';
import ChatPane from '@/components/ChatPane';
import CallsPanel from '@/components/CallsPanel';
import EmptyPane from '@/components/EmptyPane';
import SettingsMenu from '@/components/settings/SettingsMenu';
import SettingsDetail from '@/components/settings/SettingsDetail';
import type { AccountInfo } from '@/components/settings/AccountSection';
import type { Contact, Message, Profile } from '@/lib/mockData';
import { BoolPref, defaultPrefs, Prefs, SectionId, sectionTitles } from '@/lib/settings';
import {
  getSupabase,
  isSupabaseConfigured,
  type DbConversation,
  type DbEncryptedMessage,
  type DbHandshakeMessage,
  type DbProfile,
} from '@/lib/supabase';
import {
  BrowserSequenceStore,
  SecureMessenger,
  clearTrustedPeer,
  ensureLocalIdentity,
  finishHandshake,
  getTrustedPeer,
  mapEncryptedMessageToRow,
  mapRowToEncryptedMessage,
  pinTrustedPeer,
  respondHandshake,
  signHandshake,
  startHandshake,
  type HandshakeHello,
  type IdentityKeyPair,
  type LocalHandshake,
} from '@/lib/cryptoClient';

const sectionIds = Object.keys(sectionTitles) as SectionId[];

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function ChatsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [myFingerprint, setMyFingerprint] = useState('');
  const [account, setAccount] = useState<AccountInfo>({
    email: '',
    userId: '',
    memberSince: '',
    keyCreated: 'This browser (IndexedDB)',
  });

  const [view, setView] = useState<View>('chats');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [section, setSection] = useState<SectionId | null>(null);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [messages, setMessages] = useState<Record<string, Message[]>>({});
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [sessionReadyByConv, setSessionReadyByConv] = useState<Record<string, boolean>>({});
  const [handshakeStateByConv, setHandshakeStateByConv] = useState<Record<string, 'idle' | 'pending' | 'ready'>>({});
  const [handshakeErrorByConv, setHandshakeErrorByConv] = useState<Record<string, string | null>>({});
  const [profile, setProfile] = useState<Profile>({ name: 'User', username: 'user', photo: null });
  const [prefs, setPrefs] = useState<Prefs>(defaultPrefs);
  const [localKeyMismatch, setLocalKeyMismatch] = useState(false);

  // Refs for Realtime event handlers
  const userIdRef = useRef<string | null>(null);
  const identityRef = useRef<IdentityKeyPair | null>(null);
  const contactsRef = useRef<Contact[]>([]);
  const selectedIdRef = useRef<string | null>(null);
  const seqStoreRef = useRef<BrowserSequenceStore | null>(null);
  const messengersByConvRef = useRef<Map<string, { sessionId: string; messenger: SecureMessenger }>>(new Map());
  const messengersBySessionRef = useRef<Map<string, SecureMessenger>>(new Map());
  const pendingInitiatorRef = useRef<
    Map<string, { local: LocalHandshake; responderHello?: HandshakeHello; responderSig?: string }>
  >(new Map());
  const pendingResponderRef = useRef<
    Map<string, { local: LocalHandshake; initiatorHello: HandshakeHello }>
  >(new Map());
  const seenHandshakeIdsRef = useRef<Set<string>>(new Set());
  const seenMessageIdsRef = useRef<Set<string>>(new Set());

  contactsRef.current = contacts;
  selectedIdRef.current = selectedId;

  // URL query deep-links (/chats?c=..., /chats?view=settings&s=privacy)
  useEffect(() => {
    if (!router.isReady) return;
    const { c, view: v, s } = router.query;
    if (typeof c === 'string') setSelectedId(c);
    if (v === 'calls') setView('calls');
    if (v === 'settings' || v === 'profile') setView('settings');
    if (typeof s === 'string' && sectionIds.includes(s as SectionId)) {
      setView('settings');
      setSection(s as SectionId);
    }
  }, [router.isReady, router.query]);

  const loadConversationsAndMessages = useCallback(async (uid: string) => {
    const supabase = getSupabase();
    const { data: convRows, error: convErr } = await supabase
      .from('conversations')
      .select('*')
      .or(`user_a.eq.${uid},user_b.eq.${uid}`)
      .order('created_at', { ascending: false });
    if (convErr) throw convErr;

    const convs = (convRows ?? []) as DbConversation[];
    if (convs.length === 0) {
      setContacts([]);
      return;
    }

    const peerIds = convs.map((c) => (c.user_a === uid ? c.user_b : c.user_a));
    const { data: peerProfiles, error: profErr } = await supabase
      .from('profiles')
      .select('*')
      .in('id', peerIds);
    if (profErr) throw profErr;

    const profileMap = new Map<string, DbProfile>();
    for (const p of (peerProfiles ?? []) as DbProfile[]) {
      profileMap.set(p.id, p);
    }

    const convIds = convs.map((c) => c.id);
    const { data: msgRows } = await supabase
      .from('messages')
      .select('*')
      .in('conversation_id', convIds)
      .order('created_at', { ascending: true });

    const nextContacts: Contact[] = [];
    const nextVerified: Record<string, boolean> = {};
    const nextMessages: Record<string, Message[]> = {};
    const nextUnread: Record<string, number> = {};

    for (const conv of convs) {
      const peerId = conv.user_a === uid ? conv.user_b : conv.user_a;
      const peer = profileMap.get(peerId);
      if (!peer) continue;

      const trusted = await getTrustedPeer(uid, peer.id);
      const isVerified = !!trusted && !!peer.identity_public_key && trusted.publicKeyBase64 === peer.identity_public_key;
      const keyChanged = !!trusted && !!peer.identity_public_key && trusted.publicKeyBase64 !== peer.identity_public_key;

      const convMsgs = ((msgRows ?? []) as DbEncryptedMessage[]).filter((m) => m.conversation_id === conv.id);
      for (const m of convMsgs) {
        seenMessageIdsRef.current.add(m.id);
      }

      // Prior-session ciphertext is not decryptable after page reload (ephemeral keys are in-memory only).
      nextMessages[peer.id] = convMsgs.map((m) => ({
        id: m.id,
        fromMe: m.sender_id === uid,
        text: '',
        ciphertext: m.ciphertext,
        time: formatTime(m.created_at),
        status: 'expired',
      }));

      const last = convMsgs[convMsgs.length - 1];
      nextContacts.push({
        id: peer.id,
        name: peer.display_name,
        email: peer.email,
        verified: isVerified,
        fingerprint: peer.identity_fingerprint ?? '',
        lastMessage: last ? 'Encrypted message (previous session)' : 'No messages yet',
        lastTime: last ? formatTime(last.created_at) : '',
        unread: 0,
        conversationId: conv.id,
        publicKeyBase64: peer.identity_public_key,
        keyChanged,
      });
      nextVerified[peer.id] = isVerified;
      nextUnread[peer.id] = 0;
    }

    setContacts(nextContacts);
    setVerified(nextVerified);
    setMessages(nextMessages);
    setUnread(nextUnread);
  }, []);

  const activateSession = useCallback((conversationId: string, sessionId: string, messenger: SecureMessenger) => {
    messengersByConvRef.current.set(conversationId, { sessionId, messenger });
    messengersBySessionRef.current.set(sessionId, messenger);
    setSessionReadyByConv((prev) => ({ ...prev, [conversationId]: true }));
    setHandshakeStateByConv((prev) => ({ ...prev, [conversationId]: 'ready' }));
    setHandshakeErrorByConv((prev) => ({ ...prev, [conversationId]: null }));
  }, []);

  const tryCompleteInitiator = useCallback(
    async (sessionId: string) => {
      const uid = userIdRef.current;
      const myIdentity = identityRef.current;
      const entry = pendingInitiatorRef.current.get(sessionId);
      if (!uid || !myIdentity || !entry || !entry.responderHello || !entry.responderSig) return;

      const convId = entry.local.hello.conversationId;
      const peerId = entry.responderHello.senderId;

      try {
        const trustedPeer = await getTrustedPeer(uid, peerId);
        if (!trustedPeer) {
          throw new Error('Peer fingerprint is not verified in your trust store.');
        }
        const peer = contactsRef.current.find((c) => c.id === peerId);
        if (peer?.publicKeyBase64 && trustedPeer.publicKeyBase64 !== peer.publicKeyBase64) {
          throw new Error('Peer public key changed since verification. Re-verify fingerprint.');
        }

        const session = await finishHandshake(
          entry.local,
          entry.local.hello,
          entry.responderHello,
          entry.responderSig,
          trustedPeer
        );
        const initiatorSig = await signHandshake(
          entry.local.hello,
          entry.responderHello,
          myIdentity.privateKey
        );

        const supabase = getSupabase();
        const { error: sigErr } = await supabase.from('handshake_messages').insert({
          conversation_id: convId,
          session_id: sessionId,
          sender_id: uid,
          recipient_id: peerId,
          kind: 'signature',
          role: 'initiator',
          payload: { signature: initiatorSig },
        });
        if (sigErr) throw sigErr;

        if (!seqStoreRef.current) seqStoreRef.current = new BrowserSequenceStore();
        const messenger = new SecureMessenger(session, seqStoreRef.current);
        pendingInitiatorRef.current.delete(sessionId);
        activateSession(convId, sessionId, messenger);
      } catch (err) {
        setHandshakeStateByConv((prev) => ({ ...prev, [convId]: 'idle' }));
        setHandshakeErrorByConv((prev) => ({
          ...prev,
          [convId]: err instanceof Error ? err.message : 'Handshake verification failed.',
        }));
      }
    },
    [activateSession]
  );

  const handleHandshakeRow = useCallback(
    async (row: DbHandshakeMessage) => {
      if (seenHandshakeIdsRef.current.has(row.id)) return;
      seenHandshakeIdsRef.current.add(row.id);

      const uid = userIdRef.current;
      const myIdentity = identityRef.current;
      if (!uid || !myIdentity) return;
      if (row.sender_id === uid || row.recipient_id !== uid) return;

      const convId = row.conversation_id;

      try {
        if (row.kind === 'hello' && row.role === 'initiator') {
          const initiatorHello = row.payload as unknown as HandshakeHello;
          const trustedPeer = await getTrustedPeer(uid, row.sender_id);
          const peer = contactsRef.current.find((c) => c.id === row.sender_id);

          if (!trustedPeer) {
            setHandshakeErrorByConv((prev) => ({
              ...prev,
              [convId]: `${peer?.name ?? 'Contact'} tried to start a session, but their fingerprint is not verified yet.`,
            }));
            return;
          }
          if (peer?.publicKeyBase64 && trustedPeer.publicKeyBase64 !== peer.publicKeyBase64) {
            setHandshakeErrorByConv((prev) => ({
              ...prev,
              [convId]: `${peer.name}'s public key changed! Re-verify fingerprint before accepting a session.`,
            }));
            return;
          }

          const responderLocal = await respondHandshake(uid, initiatorHello);
          const responderSig = await signHandshake(
            initiatorHello,
            responderLocal.hello,
            myIdentity.privateKey
          );
          pendingResponderRef.current.set(initiatorHello.sessionId, {
            local: responderLocal,
            initiatorHello,
          });
          setHandshakeStateByConv((prev) => ({ ...prev, [convId]: 'pending' }));

          const supabase = getSupabase();
          const { error: insertErr } = await supabase.from('handshake_messages').insert([
            {
              conversation_id: convId,
              session_id: initiatorHello.sessionId,
              sender_id: uid,
              recipient_id: row.sender_id,
              kind: 'hello',
              role: 'responder',
              payload: responderLocal.hello as unknown as Record<string, unknown>,
            },
            {
              conversation_id: convId,
              session_id: initiatorHello.sessionId,
              sender_id: uid,
              recipient_id: row.sender_id,
              kind: 'signature',
              role: 'responder',
              payload: { signature: responderSig },
            },
          ]);
          if (insertErr) throw insertErr;
        } else if (row.kind === 'hello' && row.role === 'responder') {
          const entry = pendingInitiatorRef.current.get(row.session_id);
          if (!entry) return;
          entry.responderHello = row.payload as unknown as HandshakeHello;
          await tryCompleteInitiator(row.session_id);
        } else if (row.kind === 'signature' && row.role === 'responder') {
          const entry = pendingInitiatorRef.current.get(row.session_id);
          if (!entry) return;
          entry.responderSig = String(row.payload?.signature ?? '');
          await tryCompleteInitiator(row.session_id);
        } else if (row.kind === 'signature' && row.role === 'initiator') {
          const entry = pendingResponderRef.current.get(row.session_id);
          if (!entry) return;

          const initiatorSig = String(row.payload?.signature ?? '');
          const trustedPeer = await getTrustedPeer(uid, row.sender_id);
          if (!trustedPeer) {
            throw new Error('Peer fingerprint is not verified.');
          }
          const session = await finishHandshake(
            entry.local,
            entry.initiatorHello,
            entry.local.hello,
            initiatorSig,
            trustedPeer
          );
          if (!seqStoreRef.current) seqStoreRef.current = new BrowserSequenceStore();
          const messenger = new SecureMessenger(session, seqStoreRef.current);
          pendingResponderRef.current.delete(row.session_id);
          activateSession(convId, row.session_id, messenger);
        }
      } catch (err) {
        setHandshakeStateByConv((prev) => ({ ...prev, [convId]: 'idle' }));
        setHandshakeErrorByConv((prev) => ({
          ...prev,
          [convId]: err instanceof Error ? err.message : 'Handshake error.',
        }));
      }
    },
    [activateSession, tryCompleteInitiator]
  );

  const handleIncomingMessageRow = useCallback(async (row: DbEncryptedMessage) => {
    if (seenMessageIdsRef.current.has(row.id)) return;
    seenMessageIdsRef.current.add(row.id);

    const uid = userIdRef.current;
    if (!uid || row.sender_id === uid) return;

    const messenger = messengersBySessionRef.current.get(row.session_id);
    const peerId = row.sender_id;
    const time = formatTime(row.created_at);

    let msg: Message;
    if (!messenger) {
      msg = {
        id: row.id,
        fromMe: false,
        text: '',
        ciphertext: row.ciphertext,
        time,
        status: 'expired',
      };
    } else {
      try {
        const encrypted = mapRowToEncryptedMessage(row);
        const plaintext = await messenger.receive(encrypted);
        msg = {
          id: row.id,
          fromMe: false,
          text: plaintext,
          ciphertext: row.ciphertext,
          time,
          status: 'ok',
        };
      } catch {
        msg = {
          id: row.id,
          fromMe: false,
          text: '',
          ciphertext: row.ciphertext,
          time,
          status: 'tampered',
        };
      }
    }

    setMessages((prev) => ({
      ...prev,
      [peerId]: [...(prev[peerId] ?? []), msg],
    }));

    if (selectedIdRef.current !== peerId) {
      setUnread((prev) => ({ ...prev, [peerId]: (prev[peerId] ?? 0) + 1 }));
    }
  }, []);

  // Bootstrap auth, identity, conversations, and Realtime subscriptions
  useEffect(() => {
    if (!isSupabaseConfigured()) {
      router.replace('/');
      return;
    }

    let active = true;
    const supabase = getSupabase();
    let channel: ReturnType<typeof supabase.channel> | null = null;

    async function init() {
      try {
        const { data: userData } = await supabase.auth.getUser();
        const user = userData.user;
        if (!user) {
          router.replace('/');
          return;
        }
        if (!active) return;

        userIdRef.current = user.id;
        setUserId(user.id);
        seqStoreRef.current = new BrowserSequenceStore();

        const { identity } = await ensureLocalIdentity(user.id);
        identityRef.current = identity;
        setMyFingerprint(identity.fingerprint);

        const { data: myProf } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle();

        if (myProf) {
          const p = myProf as DbProfile;
          if (p.identity_public_key && p.identity_public_key !== identity.publicKeyBase64) {
            setLocalKeyMismatch(true);
          }
          setProfile({ name: p.display_name, username: p.username, photo: null });
          setAccount({
            email: p.email,
            userId: p.id,
            memberSince: new Date(p.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
            keyCreated: p.key_created_at
              ? `${new Date(p.key_created_at).toLocaleDateString()} · this browser`
              : 'This browser (IndexedDB)',
          });
        } else {
          const fallbackName = (user.email ?? 'User').split('@')[0];
          setProfile({ name: fallbackName, username: fallbackName.toLowerCase(), photo: null });
          setAccount({
            email: user.email ?? '',
            userId: user.id,
            memberSince: 'Today',
            keyCreated: 'This browser (IndexedDB)',
          });
        }

        await loadConversationsAndMessages(user.id);

        channel = supabase
          .channel(`cipherchat-${user.id}`)
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'conversations' },
            () => {
              loadConversationsAndMessages(user.id).catch(() => {});
            }
          )
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'handshake_messages' },
            (payload) => {
              handleHandshakeRow(payload.new as DbHandshakeMessage);
            }
          )
          .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'messages' },
            (payload) => {
              handleIncomingMessageRow(payload.new as DbEncryptedMessage);
            }
          )
          .subscribe();
      } finally {
        if (active) setLoading(false);
      }
    }

    init();

    return () => {
      active = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, [handleHandshakeRow, handleIncomingMessageRow, loadConversationsAndMessages, router]);

  function openChat(id: string) {
    setView('chats');
    setSelectedId(id);
    setUnread((u) => ({ ...u, [id]: 0 }));
  }

  function changeView(v: View) {
    setView(v);
    if (v === 'settings') setSection(null);
  }

  async function handleNewChat(peerEmail: string) {
    if (!userId) return;
    const supabase = getSupabase();
    const cleanEmail = peerEmail.trim().toLowerCase();
    const { data: peer, error: peerErr } = await supabase
      .from('profiles')
      .select('*')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (peerErr) throw peerErr;
    if (!peer) throw new Error(`No CipherChat user found with email ${cleanEmail}.`);
    if (peer.id === userId) throw new Error('You cannot start a chat with yourself.');

    const existing = contacts.find((c) => c.id === peer.id);
    if (existing) {
      openChat(existing.id);
      return;
    }

    const [userA, userB] = userId < peer.id ? [userId, peer.id] : [peer.id, userId];
    const { error: convErr } = await supabase.from('conversations').insert({
      user_a: userA,
      user_b: userB,
    });
    if (convErr && !convErr.message.toLowerCase().includes('duplicate')) {
      throw convErr;
    }

    await loadConversationsAndMessages(userId);
    openChat(peer.id);
  }

  async function handleVerifyContact(peerId: string, confirm: boolean) {
    if (!userId) return;
    const peer = contacts.find((c) => c.id === peerId);
    if (!peer || !peer.publicKeyBase64) return;

    if (confirm) {
      if (peer.keyChanged) {
        await clearTrustedPeer(userId, peerId);
      }
      await pinTrustedPeer(userId, peerId, peer.publicKeyBase64, peer.fingerprint);
      setVerified((prev) => ({ ...prev, [peerId]: true }));
      setContacts((prev) =>
        prev.map((c) => (c.id === peerId ? { ...c, verified: true, keyChanged: false } : c))
      );
    } else {
      await clearTrustedPeer(userId, peerId);
      setVerified((prev) => ({ ...prev, [peerId]: false }));
      setContacts((prev) => prev.map((c) => (c.id === peerId ? { ...c, verified: false } : c)));
      if (peer.conversationId) {
        const active = messengersByConvRef.current.get(peer.conversationId);
        if (active) {
          messengersBySessionRef.current.delete(active.sessionId);
          messengersByConvRef.current.delete(peer.conversationId);
        }
        setSessionReadyByConv((prev) => ({ ...prev, [peer.conversationId!]: false }));
        setHandshakeStateByConv((prev) => ({ ...prev, [peer.conversationId!]: 'idle' }));
      }
    }
  }

  async function handleStartHandshake(contact: Contact) {
    if (!userId || !contact.conversationId) return;
    const convId = contact.conversationId;
    setHandshakeErrorByConv((prev) => ({ ...prev, [convId]: null }));

    try {
      const trusted = await getTrustedPeer(userId, contact.id);
      if (!trusted || trusted.publicKeyBase64 !== contact.publicKeyBase64) {
        throw new Error('Verify this contact’s fingerprint in Privacy settings first.');
      }

      const local = await startHandshake(userId, contact.id, convId);
      pendingInitiatorRef.current.set(local.hello.sessionId, { local });
      setHandshakeStateByConv((prev) => ({ ...prev, [convId]: 'pending' }));

      const supabase = getSupabase();
      const { error: insertErr } = await supabase.from('handshake_messages').insert({
        conversation_id: convId,
        session_id: local.hello.sessionId,
        sender_id: userId,
        recipient_id: contact.id,
        kind: 'hello',
        role: 'initiator',
        payload: local.hello as unknown as Record<string, unknown>,
      });
      if (insertErr) throw insertErr;
    } catch (err) {
      setHandshakeStateByConv((prev) => ({ ...prev, [convId]: 'idle' }));
      setHandshakeErrorByConv((prev) => ({
        ...prev,
        [convId]: err instanceof Error ? err.message : 'Could not start handshake.',
      }));
    }
  }

  async function send(text: string) {
    if (!selectedId || !userId) return;
    const target = contacts.find((c) => c.id === selectedId);
    if (!target?.conversationId) return;

    const active = messengersByConvRef.current.get(target.conversationId);
    if (!active) {
      setHandshakeErrorByConv((prev) => ({
        ...prev,
        [target.conversationId!]: 'No active E2EE session. Start a secure session first.',
      }));
      return;
    }

    try {
      const envelope = await active.messenger.send(text);
      const rowPayload = mapEncryptedMessageToRow(envelope);
      const supabase = getSupabase();
      const { data: inserted, error: insertErr } = await supabase
        .from('messages')
        .insert(rowPayload)
        .select('id, created_at')
        .single();
      if (insertErr) throw insertErr;

      if (inserted?.id) seenMessageIdsRef.current.add(inserted.id);

      const now = formatTime(inserted?.created_at ?? new Date().toISOString());
      const msg: Message = {
        id: inserted?.id ?? String(Date.now()),
        fromMe: true,
        text,
        ciphertext: envelope.ciphertext,
        time: now,
        status: 'ok',
      };
      setMessages((m) => ({ ...m, [selectedId]: [...(m[selectedId] ?? []), msg] }));
    } catch (err) {
      setHandshakeErrorByConv((prev) => ({
        ...prev,
        [target.conversationId!]: err instanceof Error ? err.message : 'Failed to send encrypted message.',
      }));
    }
  }

  async function handleSignOut() {
    const supabase = getSupabase();
    await supabase.auth.signOut();
    router.replace('/');
  }

  async function handleRegisterLocalKey() {
    if (!userId || !identityRef.current) return;
    const supabase = getSupabase();
    const { error } = await supabase
      .from('profiles')
      .update({
        identity_public_key: identityRef.current.publicKeyBase64,
        identity_fingerprint: identityRef.current.fingerprint,
        key_created_at: new Date().toISOString(),
      })
      .eq('id', userId);
    if (!error) {
      setLocalKeyMismatch(false);
    }
  }

  const togglePref = (k: BoolPref) => setPrefs((p) => ({ ...p, [k]: !p[k] }));
  const setPref = <K extends keyof Prefs>(k: K, v: Prefs[K]) => setPrefs((p) => ({ ...p, [k]: v }));

  const listContacts = contacts.map((c) => {
    const last = messages[c.id]?.[messages[c.id].length - 1];
    return {
      ...c,
      unread: unread[c.id] ?? 0,
      lastMessage: last
        ? last.status === 'ok'
          ? last.text
          : last.status === 'tampered'
          ? 'Message rejected (integrity check failed)'
          : 'Encrypted message (previous session)'
        : c.lastMessage,
      lastTime: last?.time ?? c.lastTime,
    };
  });

  const totalUnread = Object.values(unread).filter((n) => n > 0).length;
  const contact = selectedId ? listContacts.find((c) => c.id === selectedId) ?? null : null;
  const chatOpen = view === 'chats' && !!contact;
  const sectionOpen = view === 'settings' && !!section;
  const detailOpen = chatOpen || sectionOpen;

  let title = 'Chats';
  if (view === 'calls') title = 'Calls';
  if (view === 'settings') title = section ? sectionTitles[section] : 'Settings';
  if (chatOpen) title = contact!.name;

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-white text-sm text-slate-500">
        Loading CipherChat &amp; local Ed25519 keys…
      </div>
    );
  }

  return (
    <>
      <Head><title>{`${title} · CipherChat`}</title></Head>
      {localKeyMismatch && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-950">
          <span>
            <strong>Key mismatch:</strong> This browser&rsquo;s local Ed25519 private key does not match your registered Supabase public key (e.g. Incognito/new browser). Signatures will fail until you switch back or register this browser&rsquo;s key.
          </span>
          <button
            type="button"
            onClick={handleRegisterLocalKey}
            className="rounded-full bg-amber-900 px-3 py-1 font-semibold text-white hover:bg-amber-800"
          >
            Register this browser&rsquo;s key
          </button>
        </div>
      )}
      <div className="flex h-screen overflow-hidden bg-white">
        <Sidebar view={view} onChange={changeView} unread={totalUnread} profile={profile} />

        {/* Middle column */}
        <aside className={`${detailOpen ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r border-slate-200 bg-white md:w-[360px] lg:w-[400px]`}>
          {view === 'chats' && (
            <ChatListPanel
              contacts={listContacts}
              selectedId={selectedId}
              verified={verified}
              onSelect={openChat}
              onNewChat={handleNewChat}
            />
          )}
          {view === 'calls' && <CallsPanel />}
          {view === 'settings' && <SettingsMenu profile={profile} active={section} onOpen={setSection} />}
        </aside>

        {/* Right column */}
        <main className={`${detailOpen ? 'flex' : 'hidden md:flex'} min-w-0 flex-1`}>
          {chatOpen ? (
            <ChatPane
              contact={contact!}
              verified={!!verified[contact!.id]}
              sessionReady={!!(contact!.conversationId && sessionReadyByConv[contact!.conversationId])}
              handshakeState={
                (contact!.conversationId && handshakeStateByConv[contact!.conversationId]) || 'idle'
              }
              handshakeError={
                (contact!.conversationId && handshakeErrorByConv[contact!.conversationId]) || null
              }
              labMode={prefs.labMode}
              messages={messages[contact!.id] ?? []}
              onSend={send}
              onStartHandshake={() => handleStartHandshake(contact!)}
              onOpenVerify={() => {
                setView('settings');
                setSection('privacy');
              }}
              onBack={() => setSelectedId(null)}
            />
          ) : sectionOpen ? (
            <SettingsDetail
              section={section!}
              onBack={() => setSection(null)}
              profile={profile}
              onProfileChange={setProfile}
              account={account}
              myFingerprint={myFingerprint}
              contacts={contacts}
              prefs={prefs}
              toggle={togglePref}
              setPref={setPref}
              verified={verified}
              onVerifyContact={handleVerifyContact}
              onSignOut={handleSignOut}
            />
          ) : view === 'calls' ? (
            <EmptyPane title="Calls" text="Start a call from your chat list. Call history shows here." />
          ) : view === 'settings' ? (
            <EmptyPane title="Settings" text="Pick a setting on the left: your profile, account, privacy and key fingerprints, agents, notifications, or help." />
          ) : (
            <EmptyPane title="CipherChat for Web" text="Pick a chat on the left or click + to start an encrypted conversation." />
          )}
        </main>
      </div>
    </>
  );
}
