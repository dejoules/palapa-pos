# Test credentials

Login is Emergent-managed Clerk (email + password). No seeded passwords.

- First Owner: sign up at /sign-up with **julio040794@gmail.com** (ADMIN_EMAIL), then the setup page asks for the
  one-time `SETUP_TOKEN` (value in /app/backend/.env) + Owner name + 6-digit Owner PIN.
- Automated testing: create Clerk test users with `python /app/backend/tests/clerk_token.py <email>` (prints a session JWT)
  or `... <email> ticket` (sign-in ticket for `/sign-in?__clerk_ticket=`). Use `+clerk_test@example.com` emails.
  A test user can only become Owner via setup if no Owner exists AND its email is in ADMIN_EMAIL; otherwise have the Owner
  activate it in /pengguna (or set role/aktif directly in Supabase table app_users).
- All test accounts and test transactions were deleted after verification; database holds master data only.
