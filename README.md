# CipherChat: Secure Messaging Application

A course project for **INSE 6110 – Foundations of Cryptography** at Concordia University.

CipherChat is a simple web chat app where messages are encrypted in the browser
before they are sent. The server only ever stores scrambled text (ciphertext),
so it can't read anyone's messages.

## How the security works

- **Key exchange (X25519):** two people agree on a shared secret key without ever sending it.
- **Signatures (Ed25519):** prove the keys really came from the right person, which blocks man-in-the-middle attacks.
- **Encryption (AES-256-GCM):** locks each message and detects if anyone changed it on the way.
- **Fingerprints:** users can compare a short code to confirm they're talking to the right person.

## What's in this repo

| Folder | What it is | Status |
|---|---|---|
| `cipherchat-ui/` | The screens (sign in, chats, settings) | Done |
| Frontend logic | Connecting the screens to real data | In progress |
| Backend | Server and API | In progress |
| Database | Users, keys and encrypted messages | In progress |
| `.github/workflows/` | CI/CD pipeline | Template for now |

The UI currently uses fake data (Alice, Bob, Charlie, David and Eve), so you
can try it without the backend.

## Try the UI

You need [Node.js](https://nodejs.org) 18 or newer.

    cd cipherchat-ui
    npm install
    npm run dev

Then open http://localhost:3000 in your browser.

## Built with

Next.js, TypeScript, Tailwind CSS, Supabase (planned), Web Crypto API.

## Note

This is a learning project. Please don't use it for real secrets.
