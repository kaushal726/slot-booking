-- People who help run the SaaS. The main admin is not here: that comes from a Cloudflare secret, so no screen can add or remove one.
CREATE TABLE platform_members (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('manager', 'viewer')),
  created_at INTEGER NOT NULL
);
