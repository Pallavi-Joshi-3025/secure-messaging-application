CipherChat — Aniket Integration Handoff
Project: INSE 6110, Secure Messaging System with End-to-End Encryption: Implementation and Security Analysis
Module contributor: Yusra Saba (crypto-dev/)
GitHub: feature/yusra-crypto-dev, [PR #1](https://github.com/Pallavi-Joshi-3025/secure-messaging-application/pull/1)
Purpose: One authoritative handoff file for the team's application developer. This document supersedes the earlier short handoff and separate Word handoff report.
Scope: Local/browser cryptography module. The Next.js application, Supabase implementation, UI, deployment and live integration are NOT complete in this module.
1. Read this first — responsibilities and readiness

Yusra owns and has implemented: Ed25519 identity keys and signatures; X25519 ephemeral agreement; HKDF-SHA-256 directional session keys; AES-256-GCM encryption/decryption with authenticated metadata; input validation; replay checks; IndexedDB identity/trust/counter persistence; local and browser demos; automated attack tests; browser benchmark.

Aniket owns: Next.js Pages Router and Tailwind integration, signup/signin and authenticated UUIDs, Supabase public identity-key records, conversation membership and Realtime message relay, PostgreSQL tables/RLS, transport of handshake messages, mapping Supabase rows to crypto objects, chat screens and safe errors, app dependencies, deployment and application-level tests. This file describes contracts to integrate, not code already implemented.

Joint: Two browsers/two accounts, independently verified identity fingerprints, live authenticated handshake, encrypted messaging both ways, no plaintext/private keys sent to Supabase, RLS negative tests, refresh and replay behavior, and evidence for final demonstration.

Evidence already available: npm run typecheck passed; npm test showed 20/20 passed; browser demo decrypted “Hello Bob!” and rejected tampering/replay; IndexedDB identity/sequence persistence and account-specific pins passed in Chrome; performance page reported PASS. These checks do not verify actual Supabase integration or prove production security.

2. Project-alignment map

Project requirement / Hari stage	Crypto implementation	Remaining application responsibility
Stage 1: registration and Ed25519 identity	identity.ts, browserStorage.ts	Signup/login, account-scoped public-key registration and verification UX
Stage 2: trusted public key and signed X25519 handshake	identity.ts, keyExchange.ts, handshake.ts, session.ts	Relay two Hello messages and two signatures; obtain actual trusted pins
Stage 3: client-side AES-256-GCM encryption	encryption.ts, replayProtection.ts	Call messenger.send in browser before Supabase insert
Stage 4: ciphertext-only Realtime delivery	EncryptedMessage object; no database client	Secure DB schema, RLS, send and subscribe, stable sender IDs
Stage 5: authenticated decryption and strict replay rejection	SecureMessenger.receive, BrowserSequenceStore	Convert DB row and render plaintext only after successful result
Security evaluation / performance	tests/, demo/	Live two-user tests, capture evidence and prepare final write-up


No changes are needed to Pallavi's visual design to use this API; app events must call the crypto functions from browser-only code.

3. Folder map and exact public APIs

crypto-dev/
  src/
    encoding.ts           protocol constants, UTF-8/Base64, validation
    identity.ts           Ed25519, fingerprints, trusted pinning
    keyExchange.ts        ephemeral X25519 exchange
    session.ts            HKDF, directional AES session keys
    handshake.ts          signed transcript and session establishment
    encryption.ts         AES-GCM encrypted-message contract
    replayProtection.ts   SecureMessenger, replay checks
    browserStorage.ts     IndexedDB identity/trust/counters
    index.ts              public exports (import from here)
  tests/                  20 automated test cases in *.test.ts
  demo/                   browser.html, trust-isolation.html, other local tests
  docs/ANIKET_HANDOFF.md  this document
Example import, after resolving a browser-only path in Next.js:
import {
  generateIdentityKeyPair,
  confirmPeerFingerprint,
  BrowserIdentityStore,
  BrowserTrustStore,
  BrowserSequenceStore,
  startHandshake,
  respondHandshake,
  signHandshake,
  finishHandshake,
  SecureMessenger
} from "<client-only-resolved-path>/index";
This is currently a standalone TS module, not a published npm package. Adjust import paths/bundling as needed, but do not rewrite the cryptographic protocol without agreeing on it and rerunning tests. Do not invoke IndexedDB during Next.js server-side rendering.

4. Core type contracts — do not change field meanings

4.1 Public handshake message
type HandshakeHello = {
  protocol: "CipherChat-v1";
  conversationId: string;
  sessionId: string;
  role: "initiator" | "responder";
  senderId: string;
  recipientId: string;
  ephemeralPublicKey: string; // Base64 of 32 raw X25519 public-key bytes
  nonce: string;              // Base64 of 32 random bytes
};
Both users must reconstruct the same initiator and responder Hello objects when signing. handshakeTranscript() uses an ordered canonical array, so incoming JSON property order does not change the signature. Each identity signs the transcript containing both participants' roles, IDs, session, nonces and ephemeral public keys.

4.2 Encrypted message (only this and public metadata go to database)
type EncryptedMessage = {
  version: 1;
  conversationId: string;
  sessionId: string;
  senderId: string;
  sequence: number;           // positive safe integer, strictly increasing
  nonce: string;              // Base64, 12 bytes (GCM IV)
  ciphertext: string;         // Base64, ciphertext only (tag separate)
  tag: string;                // Base64, 16 bytes
};
Exact AES-GCM Additional Authenticated Data (AAD):
JSON.stringify([1, conversationId, sessionId, senderId, sequence])
The header is authenticated, not encrypted: conversation/session/sender/sequence remain visible to the database/network observer. Tampering with any authenticated field should make decryption fail. Encrypt before inserting into Supabase; do not upload plaintext, secret keys, private identity keys or raw shared secrets.

4.3 Secure session
type SecureSession = {
  conversationId: string;
  sessionId: string;
  localId: string;
  peerId: string;
  sendKey: CryptoKey;     // AES-GCM, non-extractable, encrypt usage
  receiveKey: CryptoKey;  // AES-GCM, non-extractable, decrypt usage
};
HKDF derives distinct initiator→responder and responder→initiator AES-256 keys from an X25519 secret, transcript hash and shared handshake salt. This is an intentional improvement over a simplified single-key diagram and preserves the agreed algorithms.

5. Stage 1 — account creation and identity-key lifecycle

1. Complete Supabase signup/signin in Aniket's application. Obtain the signed-in user's authenticated UUID, e.g. through supabase.auth.getUser(). Never use a route parameter or form value as the trust-store owner.
2. In a browser-only handler, call const identities = new BrowserIdentityStore(); then await identities.get(user.id).
3. If no identity exists, call await generateIdentityKeyPair() and then await identities.save(user.id, identity). This creates a non-extractable Ed25519 private CryptoKey and a shareable public key/fingerprint.
4. Register only identity.publicKeyBase64 under the authenticated user's UUID in Supabase. The database must enforce owner consistency and prevent silent public-key takeover. Do not store private keys or session keys there.
5. Do not silently replace a pinned identity when a user clears IndexedDB, switches devices or regenerates keys. Provide an explicit key-change/re-verification workflow. Old messages are not automatically recoverable.
API illustration:
const identities = new BrowserIdentityStore();
let identity = await identities.get(authenticatedUser.id);
if (!identity) {
  identity = await generateIdentityKeyPair();
  await identities.save(authenticatedUser.id, identity);
}
// Aniket's code then registers identity.publicKeyBase64 with Supabase.
Security boundaries: CryptoKey.extractable === false blocks raw private-key export, not an XSS script's ability to invoke signatures using that key. Use HTTPS, CSP, escaping/sanitization, dependency hygiene and trustworthy client assets.

6. Stage 2 — independent fingerprint trust + signed handshake

6.1 Manual identity verification is a required application action
When Alice fetches Bob's public key from Supabase, she must independently compare its SHA-256 fingerprint with Bob over a trusted separate channel (in person/voice/direct QR of Bob's screen). Never automatically pass a fingerprint fetched from the same Supabase row as if it were independently verified.
const trust = new BrowserTrustStore(authenticatedUser.id);
const trustedBob = await confirmPeerFingerprint(
  trust,
  bobUserId,
  bobPublicKeyBase64,
  fingerprintConfirmedByHuman
);
BrowserTrustStore(ownerUserId) isolates Alice→Bob and Carol→Bob pin records. It prevents accidental cross-account mixing, but not same-origin malicious script access. Pin changes are rejected pending deliberate re-verification.

6.2 Four-message logical handshake
A. Initiator Hello: Alice calls startHandshake(aliceId, bobId, conversationId) and relays aliceLocal.hello through the app's authenticated handshake channel.
B. Responder Hello: Bob confirms authenticated sender/conversation membership; calls respondHandshake(bobId, aliceHello) and relays bobLocal.hello.
C. Responder signature: Bob signs signHandshake(aliceHello, bobHello, bobIdentity.privateKey) and relays his signature with authenticated sender binding.
D. Initiator signature: Alice verifies/finishes using Bob's trusted pin, signs the same transcript with her Ed25519 private key and relays her signature. Bob then verifies/finishes with Alice's trusted pin. A valid two-sided session is established only after both peers independently verify the other.

Exact functions:
// Alice (client A), with pinned public identity of Bob:
const aliceLocal = await startHandshake(aliceId, bobId, conversationId);
// Transport aliceLocal.hello -> Bob; receive Bob's Hello and signature.
const aliceSig = await signHandshake(aliceLocal.hello, bobHello, aliceIdentity.privateKey);
const aliceSession = await finishHandshake(
  aliceLocal, aliceLocal.hello, bobHello, bobSigFromBob, trustedBob
);
// Transport aliceSig -> Bob; do not send aliceLocal.ephemeralPrivateKey.

// Bob (client B), with pinned public identity of Alice:
const bobLocal = await respondHandshake(bobId, aliceHello);
const bobSig = await signHandshake(aliceHello, bobLocal.hello, bobIdentity.privateKey);
// Transport bobLocal.hello and bobSig -> Alice; receive Alice's signature.
const bobSession = await finishHandshake(
  bobLocal, aliceHello, bobLocal.hello, aliceSigFromAlice, trustedAlice
);
Important sequencing: The app must not enable chat delivery until required peer verification and handshake message exchange are complete. The module does not supply the Supabase transport, request/response state machine, timeout/retry workflow, or an explicit separate key-confirmation roundtrip. The team must document any omitted key confirmation and test the real network flow.

Reject: wrong roles, altered transcript, changed public key, forged signature, incorrect participant or conversation ID, mismatched session ID, or missing trusted pin. Do not enable unsigned handshake mode in regular chat; the unauthenticated variant exists only in a controlled demonstration test.

7. Stages 3–4 — send authenticated ciphertext only
// Run in a browser event handler after a successful authenticated handshake.
const counters = new BrowserSequenceStore();
const messenger = new SecureMessenger(aliceSession, counters);
const envelope = await messenger.send("Hello Bob!");
// App maps envelope to DB columns and submits encrypted fields only.
- SecureMessenger.send atomically reserves the next sequence for (sessionId, senderId) before encryption. Failed sends may leave sequence gaps; reusing a value would be unsafe.
- AES-GCM uses a new random 12-byte nonce per encryption and a 16-byte authentication tag; plaintext size is capped at 1 MiB UTF-8.
- Database columns might use snake_case (conversation_id, session_id, sender_id, etc.). Map to/from the exact camelCase API object. Avoid coercions that change identifiers or precision of safe-integer sequences.
- Restrict RLS to authenticated conversation members and sender-owned inserts. Protect Supabase service-role secrets server-side only. The module does not contain or deploy a database schema.
- The backend can see metadata and ciphertext, but should never receive the plaintext or the session/private keys.

8. Stage 5 — decrypt, verify and reject stale messages
// In the authenticated recipient's browser, after database-row mapping:
try {
  const message = mapDatabaseRowToEncryptedMessage(row); // Aniket implements
  const plaintext = await messenger.receive(message);
  showVerifiedPlaintext(plaintext); // UI integration
} catch {
  showVerificationError("Could not verify message"); // UI integration
}
SecureMessenger.receive verifies message version, expected conversation/session/sender and AES-GCM tag, then persists strict anti-replay acceptance for (sessionId, peer senderId). Plaintext must never be shown before both tag and sequence checks succeed.

The chosen replay rule is sequence > lastSeen, matching Hari's receiver diagram. It rejects duplicates/stale rows but also rejects legitimate delayed or out-of-order messages. Do not silently convert to a different replay algorithm without discussing and retesting the requirement.

9. Browser storage / refresh lifecycle
- BrowserIdentityStore: IndexedDB identity records scoped to local authenticated account ID; private Ed25519 CryptoKey is non-extractable.
- BrowserTrustStore(ownerUserId): IndexedDB peer pins scoped to the local owner; must receive the verified Supabase Auth UUID.
- BrowserSequenceStore: IndexedDB outgoing/incoming counters updated in readwrite transactions. Browser test demonstrated persistence and re-created receiver replay rejection.
- Session keys are held in memory, not persisted. Reloading the page requires a new authenticated ephemeral handshake. Prior-session ciphertext is not decryptable after refresh in this educational prototype; don't promise persistent readable chat history.
- Prevent stale sessions after sign-out or user-switch; coordinate concurrent tabs and retry/duplicate Realtime delivery in app code.
- Clearing site data or switching devices loses identity/pin/counter state and requires an explicit key enrollment and trust process.

10. Test protocol for joint integration acceptance
Test	Expected result / owner
Two signed-in accounts on separate browser profiles	Auth UUIDs and separate keys stay correct — Aniket + Yusra
Human fingerprint comparison	Peer key is accepted only after independent verification — joint
Normal messages both directions	64, 256, 1024, 4096 B plaintext matches after tag+replay checks — joint
Actual Supabase database/network inspection	Only public keys, metadata, ciphertext, tag; never plaintext/private/session keys — Aniket + Yusra
Alter ciphertext, tag, nonce or authenticated metadata	Recipient rejects and shows safe error — joint
Replace ephemeral key / forge signature	Authenticated handshake rejects substitution — joint
Demo-only unauthenticated MITM	Attacker decrypts/re-encrypts in isolated test; NEVER in real UI — Yusra
Duplicate / lower sequence, including page reload with persisted counters	Reject; document delayed-message limitation — joint
Unauthenticated user and nonmember DB access	RLS denies reads/inserts; sender spoof denied — Aniket
Refresh and expired session	Re-handshake required; old ciphertext history is unreadable — joint
Chrome browser benchmark	Capture times/overhead with environment, run count and synthetic sizes — Yusra


11. Reproduce the module test evidence
At repo root: cd crypto-dev, then:
npm install
npm run typecheck
npm test
npm run build
npm run browser-demo
Open http://localhost:4173/demo/browser.html. Separate browser test pages: demo/CipherChat_Storage_Test.html, demo/trust-isolation.html, and demo/CipherChat_Browser_Performance_Test.html if present in the shared branch. The previous automated run showed 20 passed, 0 failed; Chrome smoke, storage persistence, owner-specific trust isolation and benchmark all reported PASS. These are module-level results, not an integrated app acceptance result.

Recorded benchmark (19 Nov 2026): 5 handshake trials average 0.840 ms (excluding initial identity-key generation), 20 encryption/decryption trials for each of 64, 256, 1024, 4096 bytes. Per-message encrypt/decrypt means (ms): 64B 0.090/0.040; 256B 0.035/0.095; 1024B 0.045/0.265; 4096B 0.100/0.645. Browser/device specific and not production performance claims.

12. Integration conditions, limitations and security warnings

1. Do not merge into main solely because module tests or GitHub CI passed. Demonstrate two-real-browser transport and RLS negatives first.
2. Verified fingerprint pinning is an application trust interaction, not a property automatic from Supabase authentication.
3. Web Crypto and IndexedDB must execute in browser-only event handlers/hooks; avoid SSR and premature execution during import.
4. The code is an educational prototype, not a formally verified protocol; session recovery, Double Ratchet, multi-device support and full forward secrecy over history are not claimed.
5. Runtime XSS/compromised browser code may use non-extractable keys and read decrypted message contents. Enable HTTPS, CSP, dependency audits, input escaping and safe secret handling.
6. Nonces are randomly generated, not mathematically guaranteed never to collide; ensure new ephemeral sessions, bounded message volumes and no reset/reuse of old sessions or keys.
7. SQL starter was intentionally not committed by Yusra; Aniket owns actual tables, RLS policies and Realtime subscriptions.
8. Test-only unauthenticated key exchange must not be accessible from normal chat UI.

13. Traceability to submitted documents

- Course outline: design secure communication system, implement encryption/decryption, security analysis and 20-minute demonstration.
- Team proposal: Next.js Pages Router + Supabase; X25519 + HKDF-SHA-256 + Ed25519 + AES-256-GCM; browser crypto; MITM/tamper/benchmark experiments.
- Hari architecture: p.1 client-side crypto; p.2 identity creation; p.3 key establishment; pp.4–5 encrypt/transmit/decrypt; p.6 two-party handshake; pp.7–8 AAD and strict sequence checks; p.9 attack cases.
- Intentional strengthening: directional send/receive keys and adding sessionId to authenticated metadata. No change to the four required algorithms.
Course administration note: The course requires an AI-use disclosure appendix with generated content and prompts in the final submitted project. The optional draft appendix file can be omitted from this GitHub module; removing that draft does not remove the course requirement.

14. For Aniket

1. Confirm the Next.js client folder and authenticated UUID source.
2. Define database row/event types matching HandshakeHello, EncryptedMessage and member RLS.
3. Implement a real independent fingerprint-confirmation screen using Pallavi's UI components.
4. Relay Alice Hello → Bob Hello/signature → Alice signature; verify both ends and do not send secrets.
5. Call SecureMessenger.send before Supabase insertion and SecureMessenger.receive before chat rendering.
6. Demonstrate two-browser traffic, tampering, replay, RLS denials, refresh behavior and capture screenshots/logs.
7. Coordinate any protocol change with Yusra and Hari; preserve the accepted course scope.
