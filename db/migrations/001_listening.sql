CREATE SCHEMA paperaloud_listening;

CREATE TABLE paperaloud_listening.scores (
  paper text PRIMARY KEY CHECK (paper ~ '^(\d{4}\.\d{4,5}|[a-z][a-z-]*(\.[a-z]{2})?/\d{7})$'),
  points bigint NOT NULL CHECK (points BETWEEN 0 AND 9007199254740991),
  legacy_points bigint NOT NULL DEFAULT 0 CHECK (legacy_points BETWEEN 0 AND points)
);

CREATE TABLE paperaloud_listening.credits (
  visitor text NOT NULL,
  paper text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('abstract', 'conclusion', 'full')),
  credited_ms bigint NOT NULL,
  expires_ms bigint NOT NULL,
  PRIMARY KEY (visitor, paper, mode)
);
CREATE INDEX listening_credits_expiry ON paperaloud_listening.credits (expires_ms);
CREATE INDEX listening_credits_recent ON paperaloud_listening.credits (visitor, credited_ms);

CREATE TABLE paperaloud_listening.sessions (
  id text PRIMARY KEY,
  visitor text NOT NULL,
  issued_ms bigint NOT NULL,
  token_expiry_ms bigint NOT NULL,
  last_ms bigint NOT NULL,
  expires_ms bigint NOT NULL,
  sequence integer NOT NULL DEFAULT 0,
  wall_ms integer NOT NULL DEFAULT 0,
  media_ms integer NOT NULL DEFAULT 0,
  duration_ms integer NOT NULL DEFAULT 0,
  receipt bigint
);
CREATE INDEX listening_sessions_expiry ON paperaloud_listening.sessions (expires_ms);
CREATE INDEX listening_sessions_active ON paperaloud_listening.sessions (visitor, last_ms) WHERE receipt IS NULL;

CREATE TABLE paperaloud_listening.rate_windows (
  visitor text NOT NULL,
  action text NOT NULL,
  attempts integer NOT NULL,
  expires_ms bigint NOT NULL,
  PRIMARY KEY (visitor, action)
);
CREATE INDEX listening_rate_expiry ON paperaloud_listening.rate_windows (expires_ms);

CREATE TABLE paperaloud_listening.challenges (
  visitor text NOT NULL,
  id text NOT NULL,
  expires_ms bigint NOT NULL,
  PRIMARY KEY (visitor, id)
);
CREATE INDEX listening_challenges_expiry ON paperaloud_listening.challenges (expires_ms);

CREATE TABLE paperaloud_listening.maintenance (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  next_ms bigint NOT NULL DEFAULT 0
);
INSERT INTO paperaloud_listening.maintenance DEFAULT VALUES;

CREATE FUNCTION paperaloud_listening.cleanup()
RETURNS boolean LANGUAGE plpgsql
SET search_path = pg_catalog, paperaloud_listening AS $$
DECLARE
  now_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000);
  table_name text;
BEGIN
  PERFORM 1 FROM maintenance WHERE singleton AND next_ms <= now_ms FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE maintenance SET next_ms = now_ms + 60000 WHERE singleton;
  FOREACH table_name IN ARRAY ARRAY['sessions', 'credits', 'rate_windows', 'challenges'] LOOP
    EXECUTE format(
      'DELETE FROM %1$I WHERE ctid IN (
        SELECT ctid FROM %1$I WHERE expires_ms <= $1 ORDER BY expires_ms LIMIT 1000 FOR UPDATE SKIP LOCKED
      )', table_name
    ) USING now_ms;
  END LOOP;
  RETURN true;
END;
$$;

CREATE FUNCTION paperaloud_listening.transact(
  p_action text, p_visitor text, p_paper text, p_mode text, p_id text,
  p_token_expiry bigint, p_sequence integer, p_wall integer, p_media integer, p_duration integer,
  p_challenge_id text, p_challenge_correct boolean
)
RETURNS TABLE(outcome text, reason text, value bigint)
LANGUAGE plpgsql
SET search_path = pg_catalog, paperaloud_listening AS $$
DECLARE
  now_ms bigint;
  state sessions%ROWTYPE;
  attempts integer;
  active_count integer;
  threshold integer := CASE WHEN p_mode = 'full' THEN 60000 ELSE 10000 END;
  weight integer := CASE WHEN p_mode = 'full' THEN 3 ELSE 1 END;
  verified_wall bigint;
  rejection text;
BEGIN
  -- Serialize requests from one anonymous visitor, including starts for different papers.
  -- The lock is scoped to this SQL transaction so PgBouncer can reuse the connection.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_visitor, 0));
  now_ms := floor(extract(epoch FROM clock_timestamp()) * 1000);
  SELECT * INTO state FROM sessions WHERE id = p_id AND visitor = p_visitor FOR UPDATE;

  IF p_action = 'start' THEN
    IF EXISTS (SELECT 1 FROM credits WHERE visitor = p_visitor AND paper = p_paper
               AND mode = p_mode AND expires_ms > now_ms) THEN
      PERFORM paperaloud_listening.cleanup();
      RETURN QUERY SELECT 'duplicate', 'already_credited', COALESCE((SELECT points FROM scores WHERE paper = p_paper), 0);
      RETURN;
    END IF;
    IF state.expires_ms > now_ms AND state.token_expiry_ms > now_ms THEN
      RETURN QUERY SELECT 'started', NULL::text, state.token_expiry_ms;
      RETURN;
    END IF;
  ELSIF state.id IS NULL OR state.expires_ms <= now_ms THEN
    RETURN QUERY SELECT 'expired', 'session_missing', NULL::bigint;
    RETURN;
  ELSIF state.token_expiry_ms <> p_token_expiry OR state.token_expiry_ms <= now_ms THEN
    RETURN QUERY SELECT 'expired', 'session_replaced_or_expired', NULL::bigint;
    RETURN;
  ELSIF p_action = 'cancel' THEN
    DELETE FROM sessions WHERE id = p_id AND receipt IS NULL;
    RETURN QUERY SELECT 'closed', NULL::text, NULL::bigint;
    RETURN;
  END IF;

  INSERT INTO rate_windows AS w (visitor, action, attempts, expires_ms)
  VALUES (p_visitor, p_action, 1, now_ms + CASE WHEN p_action = 'start' THEN 60000 ELSE 10000 END)
  ON CONFLICT (visitor, action) DO UPDATE
  SET attempts = CASE WHEN w.expires_ms <= now_ms THEN 1 ELSE least(w.attempts + 1, 1000) END,
      expires_ms = CASE WHEN w.expires_ms <= now_ms THEN excluded.expires_ms ELSE w.expires_ms END
  RETURNING w.attempts INTO attempts;

  IF p_action = 'start' OR (state.receipt IS NULL AND state.last_ms <= now_ms - 20000) THEN
    SELECT count(*) INTO active_count FROM sessions
      WHERE visitor = p_visitor AND receipt IS NULL AND last_ms > now_ms - 20000 AND token_expiry_ms > now_ms;
  END IF;

  IF p_action = 'start' THEN
    IF attempts > 30 OR active_count >= 6 THEN
      RETURN QUERY SELECT 'limited', CASE WHEN attempts > 30 THEN 'start_rate' ELSE 'active_sessions' END, NULL::bigint;
      RETURN;
    END IF;
    IF active_count >= 3 OR attempts > 10 OR
       (SELECT count(*) FROM credits WHERE visitor = p_visitor AND credited_ms > now_ms - 3600000) >= 12 THEN
      IF p_challenge_id IS NULL THEN
        RETURN QUERY SELECT 'challenge', 'suspicious_activity', NULL::bigint;
        RETURN;
      END IF;
      INSERT INTO challenges AS c (visitor, id, expires_ms) VALUES (p_visitor, p_challenge_id, now_ms + 120000)
      ON CONFLICT (visitor, id) DO UPDATE SET expires_ms = excluded.expires_ms WHERE c.expires_ms <= now_ms;
      IF NOT FOUND THEN
        RETURN QUERY SELECT 'invalid', 'challenge_replay', NULL::bigint;
        RETURN;
      ELSIF NOT p_challenge_correct THEN
        RETURN QUERY SELECT 'challenge', 'challenge_answer', NULL::bigint;
        RETURN;
      END IF;
    END IF;

    DELETE FROM sessions WHERE id = p_id;
    INSERT INTO sessions (id, visitor, issued_ms, token_expiry_ms, last_ms, expires_ms)
    VALUES (p_id, p_visitor, now_ms, now_ms + 900000, now_ms, now_ms + 60000);
    -- Cleanup is part of the same round trip. It never waits on another
    -- session's rows and never touches aggregate scores.
    PERFORM paperaloud_listening.cleanup();
    RETURN QUERY SELECT 'started', NULL::text, now_ms + 900000;
    RETURN;
  END IF;

  IF attempts > 60 THEN
    RETURN QUERY SELECT 'limited', 'heartbeat_rate', NULL::bigint;
    RETURN;
  ELSIF (p_sequence, p_wall, p_media, p_duration) = (state.sequence, state.wall_ms, state.media_ms, state.duration_ms) THEN
    IF state.receipt IS NOT NULL THEN
      RETURN QUERY SELECT 'counted', NULL::text, COALESCE((SELECT points FROM scores WHERE paper = p_paper), state.receipt);
    ELSE
      RETURN QUERY SELECT 'pending', NULL::text, NULL::bigint;
    END IF;
    RETURN;
  ELSIF state.receipt IS NOT NULL OR p_sequence <> state.sequence + 1 THEN
    RETURN QUERY SELECT 'replay', 'sequence', NULL::bigint;
    RETURN;
  ELSIF state.last_ms <= now_ms - 20000 AND active_count >= 6 THEN
    DELETE FROM sessions WHERE id = p_id;
    RETURN QUERY SELECT 'limited', 'active_sessions', NULL::bigint;
    RETURN;
  END IF;

  IF p_wall <= state.wall_ms OR p_media <= state.media_ms OR
     p_media - state.media_ms > (p_wall - state.wall_ms) * 2 + 20 OR
     (p_media - state.media_ms + 20) * 2 < p_wall - state.wall_ms THEN
    rejection := 'playback_progress';
  ELSIF p_wall > now_ms - state.issued_ms + 750 THEN
    rejection := 'elapsed_time';
  ELSIF p_duration > 0 AND (p_media > p_duration + 50 OR p_duration >= threshold) THEN
    rejection := 'short_duration';
  END IF;
  IF rejection IS NOT NULL THEN
    DELETE FROM sessions WHERE id = p_id;
    RETURN QUERY SELECT 'invalid', rejection, NULL::bigint;
    RETURN;
  END IF;

  verified_wall := least(p_wall, now_ms - state.issued_ms);
  IF (p_sequence >= 2 AND verified_wall >= threshold) OR
     (now_ms - state.issued_ms >= 3000 AND p_duration > 0 AND p_media * 5 >= p_duration * 4
      AND verified_wall * 10 >= p_duration * 4) THEN
    INSERT INTO credits AS c (visitor, paper, mode, credited_ms, expires_ms)
    VALUES (p_visitor, p_paper, p_mode, now_ms, now_ms + 86400000)
    ON CONFLICT (visitor, paper, mode) DO UPDATE SET credited_ms = now_ms, expires_ms = excluded.expires_ms
    WHERE c.expires_ms <= now_ms;
    IF NOT FOUND THEN
      DELETE FROM sessions WHERE id = p_id;
      RETURN QUERY SELECT 'duplicate', 'already_credited', COALESCE((SELECT points FROM scores WHERE paper = p_paper), 0);
      RETURN;
    END IF;

    INSERT INTO scores AS s (paper, points) VALUES (p_paper, weight)
    ON CONFLICT (paper) DO UPDATE SET points = s.points + excluded.points
    RETURNING s.points INTO state.receipt;
  END IF;

  UPDATE sessions SET last_ms = now_ms, sequence = p_sequence, wall_ms = p_wall,
    media_ms = p_media, duration_ms = p_duration, receipt = state.receipt,
    expires_ms = now_ms + CASE WHEN state.receipt IS NULL THEN 60000 ELSE 90000 END
  WHERE id = p_id;
  RETURN QUERY SELECT CASE WHEN state.receipt IS NULL THEN 'pending' ELSE 'counted' END, NULL::text, state.receipt;
END;
$$;
