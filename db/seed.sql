INSERT INTO events (id, title, starts_at, capacity, waitlist_count) VALUES
  ('00000000-0000-4000-8000-000000000001', 'Spring Fan Meeting', now() + interval '10 days', 50, 0),
  ('00000000-0000-4000-8000-000000000002', 'Summer Concert Night', now() + interval '20 days', 10000, 0),
  ('00000000-0000-4000-8000-000000000003', 'Sold Out Fan Meeting', now() + interval '30 days', 5, 3)
ON CONFLICT (id) DO NOTHING;

INSERT INTO attendees (id, event_id, name, email, status)
SELECT ('00000000-0000-4001-8000-' || lpad(to_hex(1000 + n), 12, '0'))::uuid,
       '00000000-0000-4000-8000-000000000001', 'Fan ' || n, 'fan' || n || '@example.com', 'confirmed'
FROM generate_series(1, 20) AS n
ON CONFLICT DO NOTHING;

INSERT INTO attendees (id, event_id, name, email, status)
SELECT ('00000000-0000-4002-8000-' || lpad(to_hex(1000 + n), 12, '0'))::uuid,
       '00000000-0000-4000-8000-000000000002', 'Guest ' || n, 'guest' || n || '@example.com', 'confirmed'
FROM generate_series(1, 200) AS n
ON CONFLICT DO NOTHING;

INSERT INTO attendees (id, event_id, name, email, status)
SELECT ('00000000-0000-4003-8000-' || lpad(to_hex(1000 + n), 12, '0'))::uuid,
       '00000000-0000-4000-8000-000000000003',
       CASE WHEN n <= 5 THEN 'Holder ' || n ELSE 'Waiting ' || (n - 5) END,
       CASE WHEN n <= 5 THEN 'holder' || n ELSE 'waiting' || (n - 5) END || '@example.com',
       CASE WHEN n <= 5 THEN 'confirmed' ELSE 'waitlisted' END
FROM generate_series(1, 8) AS n
ON CONFLICT DO NOTHING;
