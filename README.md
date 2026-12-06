# CipherChat — End-to-End Encrypted Messaging Application

**Course:** INSE 6110 — Foundations of Cryptography (Concordia University)  
**Instructor:** Dr. Ayda Basyouni  
**Team:** Aniket (40351431), Deepanshu (40356501), Pallavi Joshi (40376010), Yusra Saba (40356258), Hari Krishna Rathnakumar (40354710)

---

## 1. Overview

CipherChat is an educational end-to-end encrypted (E2EE) web messaging prototype built with **Next.js (Pages Router)**, **Tailwind CSS**, **Web Crypto API**, and **Supabase**.

All cryptographic operations—identity key generation, handshake signing, key derivation, encryption, decryption, and anti-replay checks—run **strictly inside the sender's and recipient's browsers**. Supabase acts only as an untrusted transport and storage layer for public keys, conversation metadata, signed handshake payloads, and AES-256-GCM ciphertext. Plaintext messages and private/session keys never leave the browser.

---

## 2. System Architecture & How It Works

### Cryptographic Primitives (`crypto-dev/`)
1. **Identity Keys & Signatures (`Ed25519`):**
   - Generated on first sign-in using Web Crypto (`crypto.subtle.generateKey`) with `extractable: false`.
   - Stored in browser IndexedDB (`BrowserIdentityStore` in `CipherChat-Crypto-v1`), never in `localStorage` or Supabase.
   - Each user's public key is hashed with SHA-256 to produce a human-comparable **64-hex-character fingerprint**.
2. **Out-of-Band Fingerprint Verification & Pinning (`BrowserTrustStore`):**
   - Users compare SHA-256 fingerprints out-of-band (in person, voice call, etc.) in **Settings → Privacy → Verify contacts**.
   - `confirmPeerFingerprint()` verifies the fingerprint matches the fetched public key and pins the record in IndexedDB scoped to the authenticated user's UUID.
   - If a peer's public key changes later, the UI flags **Key changed!** and blocks sessions until explicit re-verification.
3. **Authenticated Ephemeral Key Exchange (`X25519` + `Ed25519`):**
   - Before chatting, peers run a **4-message logical handshake** over Supabase Realtime (`public.handshake_messages`):
     1. **Initiator Hello:** Alice generates an ephemeral X25519 key pair + 32-byte random nonce and sends `HandshakeHello` (`protocol: "CipherChat-v1"`).
     2. **Responder Hello:** Bob validates Alice's Hello, generates his own ephemeral X25519 key pair + 32-byte nonce, and sends his `HandshakeHello`.
     3. **Responder Signature:** Bob signs the canonical `handshakeTranscript(initiatorHello, responderHello)` with his Ed25519 private key and sends the signature.
     4. **Initiator Signature:** Alice verifies Bob's signature against Bob's pinned public key, signs the same transcript with her Ed25519 private key, and sends her signature. Bob verifies Alice's signature against Alice's pinned public key.
4. **Directional Session Key Derivation (`HKDF-SHA-256`):**
   - Both peers compute the X25519 shared secret and derive distinct directional AES-256-GCM keys (`initiator → responder` and `responder → initiator`) via HKDF-SHA-256 using `SHA-256(initiatorNonce || responderNonce)` as salt and the transcript hash in the HKDF info parameter.
   - Session keys are held **in memory only** (`SecureSession`). Reloading the page clears them and requires a fresh ephemeral handshake.
5. **Authenticated Encryption & Anti-Replay (`AES-256-GCM`):**
   - `SecureMessenger.send()` atomically reserves a strictly increasing `sequence` integer in IndexedDB (`BrowserSequenceStore`), generates a fresh 12-byte random GCM IV (`nonce`), and encrypts with AES-256-GCM.
   - **Additional Authenticated Data (AAD):** `JSON.stringify([1, conversationId, sessionId, senderId, sequence])` authenticates all routing/sequence metadata alongside the ciphertext.
   - `SecureMessenger.receive()` decrypts and verifies the 16-byte GCM authentication tag first, then enforces `sequence > lastSeen` to reject duplicates and replays. Any tampering or replay causes rejection with a safe error card.

---

## 3. Database Schema & Row Level Security (`supabase/schema.sql`)

| Table | Purpose | RLS Policy Summary |
|---|---|---|
| `public.profiles` | User ID, email, display name, username, Ed25519 public key & SHA-256 fingerprint | Authenticated users can `SELECT`; only `auth.uid() = id` can `INSERT`/`UPDATE` |
| `public.conversations` | 1-on-1 conversation pairs (`user_a`, `user_b`) with unique pair index | Only `user_a` or `user_b` can `SELECT`/`INSERT` |
| `public.handshake_messages` | Relays `hello` and `signature` payloads via Supabase Realtime | Only conversation members can `SELECT`; only `auth.uid() = sender_id` can `INSERT` |
| `public.messages` | Stores `version`, `sequence`, `nonce`, `ciphertext`, `tag` (no plaintext) | Only conversation members can `SELECT`; only `auth.uid() = sender_id` can `INSERT` |

`conversations`, `handshake_messages`, and `messages` are enabled on `supabase_realtime` for live delivery.

---

## 4. Repository Structure

```text
secure-messaging-application/
├── cipherchat-ui/                  # Next.js (Pages Router) + Tailwind CSS application
│   ├── components/                 # WhatsApp-style UI components (Pallavi + Aniket integration)
│   │   ├── ChatListPanel.tsx       # Conversation list + "New chat by email" modal
│   │   ├── ChatPane.tsx            # Handshake trigger, E2EE status, Ciphertext toggle, message composer
│   │   ├── MessageBubble.tsx       # Plaintext/ciphertext view, tampered rejection card, expired session note
│   │   └── settings/               # Profile, Account (info/export/sign out), Privacy (fingerprint & verify UX)
│   ├── lib/
│   │   ├── supabase.ts             # Supabase client + typed DB row definitions
│   │   ├── cryptoClient.ts         # Browser-only wrapper around crypto-dev + DB row mappers
│   │   ├── mockData.ts             # Shared UI types & UI-only call history
│   │   └── settings.ts             # Settings preferences state
│   ├── pages/
│   │   ├── index.tsx               # Sign in / Create account + Ed25519 identity enrollment
│   │   └── chats.tsx               # Main E2EE chat workspace + Realtime handshake & message handlers
│   ├── next.config.js              # Enables externalDir & .js -> .ts alias for crypto-dev
│   └── .env.example                # Template for NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY
├── crypto-dev/                     # Cryptography module (Yusra Saba)
│   ├── src/                        # encoding, identity, keyExchange, session, handshake, encryption, replayProtection, browserStorage
│   ├── tests/                      # 20 automated unit & attack tests (MITM, tampering, replay)
│   ├── demo/                       # Browser smoke, storage persistence, trust isolation, and benchmark demos
│   └── docs/ANIKET_HANDOFF.md      # Integration contract & verification checklist
├── supabase/
│   └── schema.sql                  # Full PostgreSQL schema, RLS policies, and Realtime publication
└── netlify.toml                    # Netlify build configuration (base = "cipherchat-ui", @netlify/plugin-nextjs)
```

---

## 5. Local Setup & Running

### Prerequisites
- Node.js 18+
- A Supabase project

### Step 1: Initialize Supabase
1. Open your Supabase Dashboard → **SQL Editor → New query**.
2. Paste and run [`supabase/schema.sql`](./supabase/schema.sql).
3. *(Optional for local testing)* Under **Authentication → Sign In / Providers → Email**, disable **Confirm email** so test accounts can sign in immediately.

### Step 2: Configure & Run `cipherchat-ui`
```bash
cd cipherchat-ui
cp .env.example .env.local
# Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local
npm install
npm run dev
```
*(On Windows PowerShell if `npm.ps1` is restricted by execution policy, use `npm.cmd run dev`.)*

### Step 3: Two-Browser E2EE Walkthrough
1. Open `http://localhost:3000` (or `3001` if `3000` is in use) in two separate browser profiles (e.g., normal Chrome + Incognito).
2. Create **User 1** in Window 1 and **User 2** in Window 2.
3. Click **+** in Window 1 and enter User 2's email to start a conversation.
4. In both windows, open **Settings → Privacy → Identity key fingerprint** and **Verify contacts** to compare fingerprints and mark each other verified.
5. Return to the chat, click **Start secure session**, and exchange encrypted messages. Toggle **Ciphertext** in the chat header to inspect the encrypted payload.

---

## 6. Running Cryptography Tests & Demos (`crypto-dev/`)

```bash
cd crypto-dev
npm install
npm run typecheck
npm test
npm run browser-demo
```
Open `http://localhost:4173/demo/browser.html` for the standalone tampering, replay, and unauthenticated MITM lab demonstrations.

---

## 7. Deploying to Netlify

1. Push this repository to GitHub (`.env.local` is gitignored).
2. In Netlify, choose **Add new site → Import an existing project** and select the GitHub repository (`netlify.toml` automatically sets `base = "cipherchat-ui"` and `publish = ".next"`).
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` under **Site configuration → Environment variables**.
4. Deploy.

---

## 8. Security Scope & Limitations

- **Educational prototype:** Not a production messaging system; no Double Ratchet, multi-device key sync, or persistent encrypted chat history across browser reloads (ephemeral session keys are memory-only).
- **Strict replay policy:** Enforces `sequence > lastSeen`, which rejects duplicates/replays as well as out-of-order delayed packets.
- **Browser trust boundary:** Private keys are non-extractable in Web Crypto / IndexedDB, but client-side XSS can still invoke signing/decryption in the same origin.

---

## Note
This project was developed for **INSE 6110** at Concordia University. Do not use it to protect real-world sensitive secrets.
