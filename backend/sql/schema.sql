-- PostgreSQL Schema for MEDVOX
-- Common database prepared for Phase 1 (Customer Website) and Phase 2 (Pharmacy Owner Dashboard, AI Demand Prediction, IoT Temperature Monitoring)

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'pharmacy_owner', 'admin')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_users_email ON users (email);

CREATE TABLE IF NOT EXISTS customers (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    full_name VARCHAR(120) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    preferred_town VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pharmacies (
    id SERIAL PRIMARY KEY,
    owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    name VARCHAR(160) NOT NULL,
    license_number VARCHAR(80) NOT NULL UNIQUE,
    town VARCHAR(100) NOT NULL,
    locality VARCHAR(120) NOT NULL,
    address_line VARCHAR(255) NOT NULL,
    postal_code VARCHAR(20) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    email VARCHAR(255) NOT NULL,
    opening_hours VARCHAR(120) NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    supports_delivery BOOLEAN NOT NULL DEFAULT TRUE,
    supports_pickup BOOLEAN NOT NULL DEFAULT TRUE,
    delivery_fee NUMERIC(10, 2) NOT NULL DEFAULT 2.50,
    is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_pharmacies_town ON pharmacies (town);

CREATE TABLE IF NOT EXISTS medicines (
    id SERIAL PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    generic_name VARCHAR(160),
    brand VARCHAR(120) NOT NULL,
    strength VARCHAR(60) NOT NULL,
    form VARCHAR(60) NOT NULL,
    category VARCHAR(80) NOT NULL,
    pack_size VARCHAR(60) NOT NULL,
    description TEXT NOT NULL,
    requires_prescription BOOLEAN NOT NULL DEFAULT FALSE,
    requires_cold_chain BOOLEAN NOT NULL DEFAULT FALSE,
    storage_temp_min_c DOUBLE PRECISION,
    storage_temp_max_c DOUBLE PRECISION,
    is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_medicines_name ON medicines (name);

CREATE TABLE IF NOT EXISTS pharmacy_inventory (
    id SERIAL PRIMARY KEY,
    pharmacy_id INTEGER NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
    medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
    approximate_quantity INTEGER NOT NULL DEFAULT 0 CHECK (approximate_quantity >= 0),
    availability_status VARCHAR(32) NOT NULL DEFAULT 'Unavailable' CHECK (availability_status IN ('Available', 'Low Stock', 'Unavailable')),
    unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
    reorder_threshold INTEGER NOT NULL DEFAULT 10,
    storage_zone VARCHAR(80),
    is_demo_data BOOLEAN NOT NULL DEFAULT TRUE,
    last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_pharmacy_medicine UNIQUE (pharmacy_id, medicine_id)
);

CREATE INDEX IF NOT EXISTS ix_inventory_pharmacy ON pharmacy_inventory (pharmacy_id);
CREATE INDEX IF NOT EXISTS ix_inventory_medicine ON pharmacy_inventory (medicine_id);

CREATE TABLE IF NOT EXISTS delivery_addresses (
    id SERIAL PRIMARY KEY,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    label VARCHAR(60) NOT NULL,
    recipient_name VARCHAR(120) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    street_address VARCHAR(255) NOT NULL,
    town VARCHAR(100) NOT NULL,
    landmark VARCHAR(160),
    postal_code VARCHAR(20) NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_delivery_addresses_customer ON delivery_addresses (customer_id);

CREATE TABLE IF NOT EXISTS medicine_requests (
    id SERIAL PRIMARY KEY,
    request_code VARCHAR(32) NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    preferred_pharmacy_id INTEGER REFERENCES pharmacies(id) ON DELETE SET NULL,
    medicine_name VARCHAR(160) NOT NULL,
    brand VARCHAR(120),
    strength VARCHAR(60),
    form VARCHAR(60),
    quantity_requested INTEGER NOT NULL CHECK (quantity_requested > 0),
    town VARCHAR(100),
    notes TEXT,
    status VARCHAR(40) NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted', 'Reviewing', 'Sourcing', 'Available', 'Fulfilled', 'Cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_medicine_requests_customer ON medicine_requests (customer_id);

CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    order_number VARCHAR(32) NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    pharmacy_id INTEGER NOT NULL REFERENCES pharmacies(id) ON DELETE RESTRICT,
    delivery_address_id INTEGER REFERENCES delivery_addresses(id) ON DELETE SET NULL,
    fulfillment_type VARCHAR(32) NOT NULL CHECK (fulfillment_type IN ('home_delivery', 'self_pickup')),
    delivery_address_snapshot TEXT,
    status VARCHAR(40) NOT NULL DEFAULT 'Order Placed' CHECK (
        status IN (
            'Order Placed',
            'Pharmacy Verification',
            'Accepted',
            'Preparing',
            'Out for Delivery',
            'Delivered'
        )
    ),
    requires_pharmacist_verification BOOLEAN NOT NULL DEFAULT FALSE,
    prescription_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
    prescription_reference VARCHAR(120),
    customer_notes TEXT,
    subtotal_amount NUMERIC(10, 2) NOT NULL CHECK (subtotal_amount >= 0),
    delivery_fee NUMERIC(10, 2) NOT NULL DEFAULT 0.00 CHECK (delivery_fee >= 0),
    total_amount NUMERIC(10, 2) NOT NULL CHECK (total_amount >= 0),
    is_demo_data BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_orders_customer ON orders (customer_id);
CREATE INDEX IF NOT EXISTS ix_orders_pharmacy ON orders (pharmacy_id);
CREATE INDEX IF NOT EXISTS ix_orders_status ON orders (status);

CREATE TABLE IF NOT EXISTS order_items (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE RESTRICT,
    inventory_id INTEGER REFERENCES pharmacy_inventory(id) ON DELETE SET NULL,
    medicine_name_snapshot VARCHAR(160) NOT NULL,
    brand_snapshot VARCHAR(120) NOT NULL,
    strength_snapshot VARCHAR(60) NOT NULL,
    form_snapshot VARCHAR(60) NOT NULL,
    requires_prescription BOOLEAN NOT NULL DEFAULT FALSE,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
    line_total NUMERIC(10, 2) NOT NULL CHECK (line_total >= 0)
);

CREATE INDEX IF NOT EXISTS ix_order_items_order ON order_items (order_id);

CREATE TABLE IF NOT EXISTS order_status_history (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    status VARCHAR(40) NOT NULL,
    note VARCHAR(255),
    actor_role VARCHAR(32) NOT NULL DEFAULT 'system',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_order_status_history_order ON order_status_history (order_id);

-- Phase 2 Future Architecture Tables (Dormant until Pharmacy Owner Dashboard / AI / IoT integration)
CREATE TABLE IF NOT EXISTS iot_temperature_logs (
    id SERIAL PRIMARY KEY,
    pharmacy_id INTEGER NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
    sensor_id VARCHAR(80) NOT NULL,
    storage_zone VARCHAR(80) NOT NULL,
    temperature_c DOUBLE PRECISION NOT NULL,
    humidity_pct DOUBLE PRECISION,
    is_within_range BOOLEAN NOT NULL DEFAULT TRUE,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_iot_temp_pharmacy_time ON iot_temperature_logs (pharmacy_id, recorded_at);

CREATE TABLE IF NOT EXISTS demand_forecast_records (
    id SERIAL PRIMARY KEY,
    pharmacy_id INTEGER REFERENCES pharmacies(id) ON DELETE CASCADE,
    medicine_id INTEGER NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
    town VARCHAR(100) NOT NULL,
    period_start TIMESTAMPTZ NOT NULL,
    period_end TIMESTAMPTZ NOT NULL,
    historical_units_ordered INTEGER NOT NULL DEFAULT 0,
    unmet_request_count INTEGER NOT NULL DEFAULT 0,
    predicted_demand_units DOUBLE PRECISION,
    model_version VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
