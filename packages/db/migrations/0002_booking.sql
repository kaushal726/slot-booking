-- Slot booking. A resource is what people book; a space is the ground it stands on. A full turf uses two spaces.
CREATE TABLE bk_settings (
  shop_id TEXT PRIMARY KEY REFERENCES shops(id),
  slot_minutes INTEGER NOT NULL DEFAULT 60 CHECK (slot_minutes IN (30, 60, 90, 120)),
  hold_minutes INTEGER NOT NULL DEFAULT 15 CHECK (hold_minutes BETWEEN 5 AND 240),
  days_ahead INTEGER NOT NULL DEFAULT 14 CHECK (days_ahead BETWEEN 1 AND 60),
  public_enabled INTEGER NOT NULL DEFAULT 1 CHECK (public_enabled IN (0, 1)),
  hours TEXT NOT NULL CHECK (json_valid(hours)),
  price_rules TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(price_rules))
);

CREATE TABLE bk_spaces (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  UNIQUE (shop_id, id)
);

CREATE TABLE bk_resources (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  rate_paise INTEGER NOT NULL CHECK (rate_paise >= 0),
  sort INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  UNIQUE (shop_id, id)
);

CREATE TABLE bk_resource_spaces (
  shop_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  space_id TEXT NOT NULL,
  PRIMARY KEY (shop_id, resource_id, space_id),
  FOREIGN KEY (shop_id, resource_id) REFERENCES bk_resources(shop_id, id),
  FOREIGN KEY (shop_id, space_id) REFERENCES bk_spaces(shop_id, id)
) WITHOUT ROWID;

CREATE TABLE bk_bookings (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id),
  resource_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('booking', 'block')),
  status TEXT NOT NULL CHECK (status IN ('held', 'confirmed', 'no_show', 'cancelled', 'expired')),
  source TEXT NOT NULL CHECK (source IN ('staff', 'public')),
  series_id TEXT,
  customer_id TEXT,
  contact_name TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  business_date TEXT NOT NULL,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
  price_lines TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(price_lines)),
  hold_expires_at INTEGER,
  public_token_hash TEXT UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  last_op TEXT NOT NULL,
  created_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  UNIQUE (shop_id, id),
  CHECK (end_at > start_at),
  CHECK (status <> 'held' OR hold_expires_at IS NOT NULL),
  FOREIGN KEY (shop_id, resource_id) REFERENCES bk_resources(shop_id, id),
  FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id)
);
CREATE INDEX bk_bookings_time ON bk_bookings(shop_id, start_at);
CREATE INDEX bk_bookings_customer ON bk_bookings(shop_id, customer_id, start_at);
CREATE INDEX bk_bookings_status ON bk_bookings(shop_id, status, start_at);
CREATE INDEX bk_bookings_series ON bk_bookings(shop_id, series_id);

-- One row per space per 15 minutes. The primary key is the final guard against double booking.
CREATE TABLE bk_units (
  shop_id TEXT NOT NULL,
  space_id TEXT NOT NULL,
  unit_start INTEGER NOT NULL CHECK (unit_start % 900000 = 0),
  booking_id TEXT NOT NULL,
  PRIMARY KEY (shop_id, space_id, unit_start),
  FOREIGN KEY (shop_id, space_id) REFERENCES bk_spaces(shop_id, id),
  FOREIGN KEY (shop_id, booking_id) REFERENCES bk_bookings(shop_id, id)
) WITHOUT ROWID;
CREATE INDEX bk_units_booking ON bk_units(shop_id, booking_id);
