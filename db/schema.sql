-- Pune Transit anonymous usage stats. Plain Postgres: runs on Neon now, Cloud SQL / AlloyDB later
-- (pg_dump | psql), and loads into BigQuery as is.
--
-- One row per trip search. No personal data: anon_id is a random ID made on the phone, places are
-- stored as the bus stops the trip uses (never addresses or coordinates), times are 15-minute slots.

create table if not exists trip_searches (
  id           bigserial primary key,
  created_at   timestamptz not null default now(),
  env          text not null,               -- prod | preview | dev
  anon_id      text not null,
  from_stop    text,                        -- boarding stop (or the start's stop when nothing was found)
  to_stop      text,                        -- get-off stop
  from_kind    text,                        -- my_location | place | bus_stop
  to_kind      text,
  pickup_slot  time,                        -- when the bus reaches the boarding stop, IST, 15-min slot
  dropoff_slot time,                        -- when it reaches the get-off stop, IST, 15-min slot
  trip_type    text,                        -- direct | change (null when nothing was found)
  routes       text,                        -- route numbers, e.g. "84" or "27>59"
  found        boolean not null             -- false: no trip with a live bus
);

create index if not exists trip_searches_env_time on trip_searches (env, created_at);
create index if not exists trip_searches_anon_time on trip_searches (anon_id, created_at);
