// Browser-only wrapper around Yusra's crypto-dev module.
// Never import/call these functions during Next.js SSR.
import {
  BrowserIdentityStore,
  BrowserSequenceStore,
  BrowserTrustStore,
  SecureMessenger,
  confirmPeerFingerprint,
  finishHandshake,
  fingerprintIdentityKey,
  generateIdentityKeyPair,
  openCryptoDatabase,
  respondHandshake,
  signHandshake,
  startHandshake,
  type EncryptedMessage,
  type HandshakeHello,
  type IdentityKeyPair,
  type LocalHandshake,
  type SecureSession,
  type TrustedPeerRecord,
} from '@crypto/index';
import type { DbEncryptedMessage } from './supabase';

export type {
  EncryptedMessage,
  HandshakeHello,
  IdentityKeyPair,
  LocalHandshake,
  SecureSession,
  TrustedPeerRecord,
};

export {
  BrowserIdentityStore,
  BrowserSequenceStore,
  BrowserTrustStore,
  SecureMessenger,
  confirmPeerFingerprint,
  finishHandshake,
  fingerprintIdentityKey,
  respondHandshake,
  signHandshake,
  startHandshake,
};

function assertBrowser(): void {
  if (typeof window === 'undefined') {
    throw new Error('Cryptographic operations must run in the browser.');
  }
}

/** Load or generate the local user's non-extractable Ed25519 identity key pair in IndexedDB. */
export async function ensureLocalIdentity(userId: string): Promise<{
  identity: IdentityKeyPair;
  newlyGenerated: boolean;
}> {
  assertBrowser();
  const store = new BrowserIdentityStore();
  const existing = await store.get(userId);
  if (existing) {
    return { identity: existing, newlyGenerated: false };
  }
  const identity = await generateIdentityKeyPair();
  await store.save(userId, identity);
  return { identity, newlyGenerated: true };
}

/** Get a pinned peer record for the authenticated owner, if one exists. */
export async function getTrustedPeer(
  ownerUserId: string,
  peerUserId: string
): Promise<TrustedPeerRecord | undefined> {
  assertBrowser();
  const trust = new BrowserTrustStore(ownerUserId);
  return trust.get(peerUserId);
}

/** Pin a peer's Ed25519 public key after explicit human fingerprint confirmation. */
export async function pinTrustedPeer(
  ownerUserId: string,
  peerUserId: string,
  peerPublicKeyBase64: string,
  confirmedFingerprint: string
): Promise<TrustedPeerRecord> {
  assertBrowser();
  const trust = new BrowserTrustStore(ownerUserId);
  return confirmPeerFingerprint(trust, peerUserId, peerPublicKeyBase64, confirmedFingerprint);
}

/**
 * Explicitly remove a pinned peer key (used only when the user clicks
 * "Re-verify changed key" or "Unverify").
 */
export async function clearTrustedPeer(ownerUserId: string, peerUserId: string): Promise<void> {
  assertBrowser();
  const recordId = JSON.stringify(['trusted-peer-v2', ownerUserId, peerUserId]);
  const db = await openCryptoDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('trustedPeers', 'readwrite');
      tx.objectStore('trustedPeers').delete(recordId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear trusted peer'));
    });
  } finally {
    db.close();
  }
}

/** Map a Supabase snake_case message row into the camelCase EncryptedMessage contract. */
export function mapRowToEncryptedMessage(row: DbEncryptedMessage): EncryptedMessage {
  const sequence = Number(row.sequence);
  if (!Number.isSafeInteger(sequence) || sequence <= 0) {
    throw new Error('Invalid message sequence number');
  }
  return {
    version: row.version as 1,
    conversationId: row.conversation_id,
    sessionId: row.session_id,
    senderId: row.sender_id,
    sequence,
    nonce: row.nonce,
    ciphertext: row.ciphertext,
    tag: row.tag,
  };
}

/** Map an EncryptedMessage into a Supabase snake_case insert payload. */
export function mapEncryptedMessageToRow(msg: EncryptedMessage): Omit<DbEncryptedMessage, 'id' | 'created_at'> {
  return {
    conversation_id: msg.conversationId,
    session_id: msg.sessionId,
    sender_id: msg.senderId,
    version: msg.version,
    sequence: msg.sequence,
    nonce: msg.nonce,
    ciphertext: msg.ciphertext,
    tag: msg.tag,
  };
}
