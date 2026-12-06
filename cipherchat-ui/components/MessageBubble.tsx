import type { Message } from '@/lib/mockData';
import { AlertIcon } from './Icons';

// A single message. Shows ciphertext when showCipher is on,
// a red "rejected" card when the message failed its integrity/replay check,
// and a muted note for messages from a prior ephemeral session.
export default function MessageBubble({ message, showCipher }: { message: Message; showCipher: boolean }) {
  if (message.status === 'tampered') {
    return (
      <div className="flex max-w-[85%] items-start gap-2.5 self-start rounded-xl border border-red-300 bg-red-50 px-3 py-2.5">
        <AlertIcon className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
        <div>
          <p className="text-sm font-semibold text-danger">Message rejected</p>
          <p className="text-xs text-red-900">
            AES-GCM tag or replay check failed — this message was altered or replayed.
          </p>
          {showCipher && (
            <p className="mt-1 break-all font-mono text-[11px] text-red-800">{message.ciphertext}</p>
          )}
        </div>
      </div>
    );
  }

  if (message.status === 'expired') {
    const mine = message.fromMe;
    return (
      <div className={`flex flex-col gap-1 ${mine ? 'items-end' : 'items-start'}`}>
        <div
          className={`max-w-[78%] break-words rounded-2xl border border-slate-200 bg-slate-100 px-3.5 py-2 text-xs text-slate-600 ${
            showCipher ? 'break-all font-mono' : 'italic'
          }`}
        >
          {showCipher
            ? message.ciphertext
            : 'Encrypted in a previous session (ephemeral session keys are not persisted across reloads).'}
        </div>
        <span className="text-[11px] text-slate-400">{message.time}</span>
      </div>
    );
  }

  const mine = message.fromMe;
  return (
    <div className={`flex flex-col gap-1 ${mine ? 'items-end' : 'items-start'}`}>
      <div
        className={`max-w-[78%] break-words rounded-2xl px-3.5 py-2.5 leading-snug ${
          mine ? 'rounded-br-md bg-primary text-white' : 'rounded-bl-md bg-white text-ink shadow-sm'
        } ${showCipher ? 'break-all font-mono text-xs' : 'text-[15px]'}`}
      >
        {showCipher ? message.ciphertext : message.text}
      </div>
      <span className="text-[11px] text-slate-500">
        {message.time}
        {mine && ' · Encrypted'}
      </span>
    </div>
  );
}
