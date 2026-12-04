const NAMED_SECRET_RE =
  /((?:["'][A-Za-z0-9_ ]*(?:KEY_ID|KEY|SECRET|TOKEN|PASSWORD)["']|[A-Za-z0-9_ ]*(?:KEY_ID|KEY|SECRET|TOKEN|PASSWORD))[ \t]*[:=│][ \t]*)("(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s\r\n│]+)/gi;
const URL_PASSWORD_RE =
  /([a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^:/?#\s@"']+:)(?:[^/?#\s@"']+)(@)/g;

export function redactText(text) {
  if (!text) return "";
  return String(text)
    .replace(URL_PASSWORD_RE, "$1[REDACTED]$2")
    .replace(NAMED_SECRET_RE, "$1[REDACTED]")
    .replace(/eyJ[A-Za-z0-9_\-\.]+/g, "[REDACTED_JWT]")
    .replace(/sb_(?:secret|publishable)_[A-Za-z0-9_\-]+/gi, "[REDACTED_KEY]");
}

export function sanitize(text, { anonKey, serviceRoleKey, sessionSecret } = {}) {
  if (!text) return "";
  let s = String(text);
  if (anonKey) s = s.replaceAll(anonKey, "[REDACTED_ANON_KEY]");
  if (serviceRoleKey) s = s.replaceAll(serviceRoleKey, "[REDACTED_SERVICE_KEY]");
  if (sessionSecret) s = s.replaceAll(sessionSecret, "[REDACTED_SESSION_SECRET]");
  return redactText(s);
}
