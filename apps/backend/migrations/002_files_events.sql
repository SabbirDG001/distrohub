-- MinIO holds the bytes; the database only knows what is there.
CREATE TABLE files (
  key          text PRIMARY KEY,
  size         bigint NOT NULL,
  content_type text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE products ADD FOREIGN KEY (image_key) REFERENCES files;

CREATE TABLE notifications (
  id         bigserial PRIMARY KEY,
  kind       text NOT NULL,
  message    text NOT NULL,
  data       jsonb NOT NULL DEFAULT '{}',
  event_id   uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- the audit worker may see an event twice; the second insert is a no-op
ALTER TABLE audit_log ADD COLUMN event_id uuid UNIQUE;
