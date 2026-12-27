// A browser-held credential proves ownership of the public user ID on reconnect.
export function getSessionSecret(): string {
  const key = 'dopamine_session_secret';
  let secret = localStorage.getItem(key);
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    secret = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(key, secret);
  }
  return secret;
}
