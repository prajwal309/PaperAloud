CREATE SCHEMA paperaloud_research;

CREATE TABLE paperaloud_research.versions (
  arxiv_id text NOT NULL CHECK (arxiv_id ~ '^(\d{4}\.\d{4,5}|[a-z][a-z0-9_.-]*/\d{7})$'),
  version integer NOT NULL CHECK (version >= 0),
  announcement_date date,
  submitted_at timestamptz,
  -- The payload preserves the existing Publication contract. Dates used for
  -- lookups and ordering are typed separately.
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
  PRIMARY KEY (arxiv_id, version)
);

CREATE TABLE paperaloud_research.feed_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  updated_at timestamptz,
  last_observed_at timestamptz
);
INSERT INTO paperaloud_research.feed_state DEFAULT VALUES;

CREATE FUNCTION paperaloud_research.publish(batch jsonb, observed_at timestamptz)
RETURNS integer LANGUAGE plpgsql
SET search_path = pg_catalog, paperaloud_research AS $$
DECLARE
  previous_observation timestamptz;
  changed integer;
BEGIN
  SELECT last_observed_at INTO previous_observation FROM feed_state WHERE singleton FOR UPDATE;
  -- A delayed invocation must not overwrite a more recently observed snapshot.
  IF previous_observation >= observed_at THEN RETURN 0; END IF;

  INSERT INTO versions AS existing (arxiv_id, version, announcement_date, submitted_at, metadata)
  SELECT paper->>'arxivId', coalesce((paper->>'arxivVersion')::integer, 0),
    (paper->>'listingDate')::date, (paper->>'submitted')::timestamptz,
    paper - ARRAY['listingDate', 'submitted', 'announcedAt', 'announceType', 'revisedAt']
    || jsonb_strip_nulls(jsonb_build_object(
      'announcedAt', paper->>'announcedAt', 'announceType', paper->>'announceType', 'revisedAt', paper->>'revisedAt'
    ))
  FROM jsonb_array_elements(batch) AS input(paper)
  ON CONFLICT (arxiv_id, version) DO UPDATE
  SET announcement_date = greatest(existing.announcement_date, excluded.announcement_date),
      submitted_at = coalesce(excluded.submitted_at, existing.submitted_at),
      metadata = existing.metadata || CASE
        WHEN excluded.announcement_date IS NULL AND existing.announcement_date IS NOT NULL
          THEN excluded.metadata - ARRAY['announcedAt', 'announceType']
        ELSE excluded.metadata
      END
  WHERE (existing.announcement_date, existing.submitted_at, existing.metadata) IS DISTINCT FROM
    (greatest(existing.announcement_date, excluded.announcement_date),
     coalesce(excluded.submitted_at, existing.submitted_at),
     existing.metadata || CASE
        WHEN excluded.announcement_date IS NULL AND existing.announcement_date IS NOT NULL
          THEN excluded.metadata - ARRAY['announcedAt', 'announceType']
        ELSE excluded.metadata
     END);

  GET DIAGNOSTICS changed = ROW_COUNT;
  UPDATE feed_state SET last_observed_at = observed_at,
    updated_at = CASE WHEN changed > 0 THEN clock_timestamp() ELSE updated_at END
  WHERE singleton;
  RETURN changed;
END;
$$;
