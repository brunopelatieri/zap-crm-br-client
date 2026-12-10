// E-mail do LOGIN (`auth.users`) só quando confirmado (SPEC 091 S-3).
//
// `profiles.email` é cópia editável pelo próprio usuário (policy
// `profiles_update` + supabase-js): nunca serve para dizer "quem pediu" a
// um humano. Puro, sem banco.

export function verifiedEmailOf(user: {
  email?: string | null;
  email_confirmed_at?: string | null;
}): string | null {
  const email = typeof user.email === 'string' ? user.email.trim() : '';
  return email && user.email_confirmed_at ? email : null;
}
