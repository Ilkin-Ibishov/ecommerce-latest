-- OTP sign-in no longer uses a password (the API redeems a single-use magic-link token instead).
-- Earlier logins stored HMAC(SESSION_SECRET, user id) as the password of every phone-auth user, so a leaked
-- secret would have opened any account. Clear those passwords: these users have no other way to use one.
UPDATE auth.users
SET encrypted_password = ''
WHERE email LIKE '%@phoneauth.internal'
  AND coalesce(encrypted_password, '') <> '';
