import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

export function isSupabaseConfigured(): boolean {
  return (
    supabaseUrl.startsWith('http') &&
    !supabaseUrl.includes('your-project-ref') &&
    supabaseAnonKey.length > 20 &&
    !supabaseAnonKey.includes('your-anon-public-key')
  );
}

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!client) {
    if (!isSupabaseConfigured()) {
      throw new Error(
        'Supabase is not configured. Copy .env.example to .env.local and set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.'
      );
    }
    client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

export type DbProfile = {
  id: string;
  email: string;
  display_name: string;
  username: string;
  identity_public_key: string | null;
  identity_fingerprint: string | null;
  key_created_at: string | null;
  created_at: string;
};

export type DbConversation = {
  id: string;
  user_a: string;
  user_b: string;
  created_at: string;
};

export type DbHandshakeMessage = {
  id: string;
  conversation_id: string;
  session_id: string;
  sender_id: string;
  recipient_id: string;
  kind: 'hello' | 'signature';
  role: 'initiator' | 'responder';
  payload: Record<string, unknown>;
  created_at: string;
};

export type DbEncryptedMessage = {
  id: string;
  conversation_id: string;
  session_id: string;
  sender_id: string;
  version: number;
  sequence: number;
  nonce: string;
  ciphertext: string;
  tag: string;
  created_at: string;
};
