-- Core tables shared by every product. Times are UTC epoch milliseconds; money is integer paise.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
  modules TEXT NOT NULL CHECK (json_valid(modules))
);
INSERT INTO plans (id, name, price_paise, modules) VALUES ('standard', 'Standard', 49900, '["booking"]');

CREATE TABLE shops (
  id TEXT PRIMARY KEY,
  product TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  created_at INTEGER NOT NULL,
  UNIQUE (product, slug)
);

CREATE TABLE shop_members (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  email TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
  created_at INTEGER NOT NULL,
  UNIQUE (shop_id, email)
);
CREATE INDEX shop_members_user ON shop_members(user_id);
CREATE INDEX shop_members_email ON shop_members(email);

CREATE TABLE subscriptions (
  shop_id TEXT PRIMARY KEY REFERENCES shops(id),
  plan_id TEXT NOT NULL REFERENCES plans(id),
  paid_until INTEGER NOT NULL,
  suspended_at INTEGER
);

CREATE TABLE subscription_payments (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  months INTEGER NOT NULL CHECK (months BETWEEN 1 AND 24),
  note TEXT NOT NULL DEFAULT '',
  paid_until INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX subscription_payments_shop ON subscription_payments(shop_id, created_at);

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (shop_id, phone),
  UNIQUE (shop_id, id)
);

-- Append-only ledger. effect_paise is what the entry does to money received: + for payments, - for refunds.
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  source_module TEXT NOT NULL,
  source_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('payment', 'refund', 'reversal')),
  effect_paise INTEGER NOT NULL CHECK (effect_paise <> 0),
  method TEXT NOT NULL CHECK (method IN ('cash', 'upi', 'card')),
  reverses_id TEXT UNIQUE REFERENCES payments(id),
  local_date TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  CHECK ((kind = 'reversal') = (reverses_id IS NOT NULL)),
  CHECK (kind <> 'payment' OR effect_paise > 0),
  CHECK (kind <> 'refund' OR effect_paise < 0)
);
CREATE INDEX payments_source ON payments(shop_id, source_module, source_id);
CREATE INDEX payments_date ON payments(shop_id, local_date);
CREATE TRIGGER payments_no_update BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT, 'payments are append-only'); END;
CREATE TRIGGER payments_no_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT, 'payments are append-only'); END;

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX audit_shop ON audit_log(shop_id, created_at);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;

CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX rate_limits_expiry ON rate_limits(expires_at);
