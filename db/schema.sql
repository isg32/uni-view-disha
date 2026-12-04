CREATE TABLE IF NOT EXISTS students (
  id BIGSERIAL PRIMARY KEY,
  ref_code TEXT NOT NULL UNIQUE,
  dedup_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', class TEXT NOT NULL DEFAULT '', stream TEXT NOT NULL DEFAULT '',
  interests TEXT[] NOT NULL DEFAULT '{}', college_interests TEXT[] NOT NULL DEFAULT '{}', coaching_interests TEXT[] NOT NULL DEFAULT '{}',
  extra JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS students_geo ON students (state, city);
CREATE INDEX IF NOT EXISTS students_class ON students (class, stream);

CREATE TABLE IF NOT EXISTS partners (
  id SERIAL PRIMARY KEY,
  partner_code TEXT NOT NULL UNIQUE,
  clerk_user_id TEXT NOT NULL UNIQUE,
  username TEXT NOT NULL DEFAULT '',
  organisation TEXT NOT NULL DEFAULT '',
  authorized_email TEXT NOT NULL DEFAULT '', -- required before a data request
  status TEXT NOT NULL DEFAULT 'trial' CHECK (status IN ('trial','pending_approval','approved','payment_pending','active','expired_suspended')),
  scope JSONB NOT NULL DEFAULT '{}',
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS data_requests (
  id SERIAL PRIMARY KEY,
  partner_id INT NOT NULL REFERENCES partners(id),
  filters JSONB NOT NULL,
  authorized_email TEXT NOT NULL,
  record_count INT NOT NULL,
  amount_paise INT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','paid')),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS request_students (
  request_id INT NOT NULL REFERENCES data_requests(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  PRIMARY KEY (request_id, student_id)
);

CREATE TABLE IF NOT EXISTS payments (
  order_id TEXT PRIMARY KEY,
  request_id INT NOT NULL REFERENCES data_requests(id),
  amount_paise INT NOT NULL,
  payment_id TEXT,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','failed','captured')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_events (event_id TEXT PRIMARY KEY, received_at TIMESTAMPTZ NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS activity_logs (
  id BIGSERIAL PRIMARY KEY,
  actor TEXT NOT NULL,
  partner_id INT,
  action TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Which university's list a student came from. A partner sees only students sharing one of its lists.
ALTER TABLE students ADD COLUMN IF NOT EXISTS sources TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE partners ADD COLUMN IF NOT EXISTS sources TEXT[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS students_sources ON students USING GIN (sources);
