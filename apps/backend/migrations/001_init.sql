CREATE TABLE warehouses (
  id   serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  city text NOT NULL
);

CREATE TABLE products (
  id        serial PRIMARY KEY,
  model     text NOT NULL UNIQUE,
  category  text NOT NULL CHECK (category IN ('fridge', 'tv', 'ac', 'phone')),
  price     numeric(12,2) NOT NULL CHECK (price >= 0),
  image_key text
);

CREATE TABLE serial_numbers (
  id           serial PRIMARY KEY,
  serial       text NOT NULL UNIQUE,
  product_id   int NOT NULL REFERENCES products,
  warehouse_id int NOT NULL REFERENCES warehouses,
  status       text NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock', 'reserved', 'sold'))
);

CREATE TABLE stock (
  warehouse_id int NOT NULL REFERENCES warehouses,
  product_id   int NOT NULL REFERENCES products,
  quantity     int NOT NULL CHECK (quantity >= 0),
  reserved     int NOT NULL DEFAULT 0,
  PRIMARY KEY (warehouse_id, product_id),
  CHECK (reserved >= 0 AND reserved <= quantity)
);

CREATE TABLE dealers (
  id    serial PRIMARY KEY,
  name  text NOT NULL UNIQUE,
  city  text NOT NULL,
  phone text NOT NULL
);

CREATE TABLE orders (
  id           serial PRIMARY KEY,
  dealer_id    int NOT NULL REFERENCES dealers,
  warehouse_id int NOT NULL REFERENCES warehouses,
  status       text NOT NULL DEFAULT 'placed' CHECK (status IN ('placed', 'approved', 'dispatched', 'cancelled')),
  total        numeric(14,2) NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  order_id   int NOT NULL REFERENCES orders ON DELETE CASCADE,
  product_id int NOT NULL REFERENCES products,
  qty        int NOT NULL CHECK (qty > 0),
  unit_price numeric(12,2) NOT NULL,
  PRIMARY KEY (order_id, product_id)
);

CREATE TABLE shipments (
  id            serial PRIMARY KEY,
  order_id      int NOT NULL REFERENCES orders,
  carrier       text NOT NULL,
  tracking_no   text NOT NULL UNIQUE,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'dispatched', 'delivered')),
  dispatched_at timestamptz
);

CREATE TABLE audit_log (
  id         bigserial PRIMARY KEY,
  actor      text NOT NULL,
  action     text NOT NULL,
  entity     text NOT NULL,
  entity_id  int NOT NULL,
  data       jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
