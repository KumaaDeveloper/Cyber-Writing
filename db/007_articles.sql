-- Preserve previous submissions privately. Each theme belongs to one session.
UPDATE settings SET value='0' WHERE key='writer_cooldown_hours';
CREATE TABLE article_claims (
  theme_id uuid NOT NULL REFERENCES session_themes ON DELETE CASCADE,
  owner_hash text NOT NULL, submission_id uuid NOT NULL,
  PRIMARY KEY(theme_id,owner_hash)
);
INSERT INTO article_claims
SELECT DISTINCT ON (theme_id,owner_hash) theme_id,owner_hash,id FROM submissions
WHERE submitted_at IS NOT NULL ORDER BY theme_id,owner_hash,submitted_at DESC,id;
CREATE TABLE articles (
  submission_id uuid PRIMARY KEY REFERENCES submissions ON DELETE CASCADE,
  version int NOT NULL, summary text NOT NULL, photo text NOT NULL DEFAULT '',
  published_at timestamptz NOT NULL DEFAULT now(), visible boolean NOT NULL DEFAULT true,
  fingerprint text NOT NULL, phrases text[] NOT NULL
);
CREATE INDEX articles_phrases ON articles USING gin(phrases);
CREATE INDEX articles_fingerprint ON articles(fingerprint);
CREATE INDEX articles_published ON articles(published_at DESC) WHERE visible;
CREATE TABLE article_ratings (
  article_id uuid REFERENCES articles ON DELETE CASCADE,
  reader_hash text NOT NULL, score int NOT NULL CHECK(score BETWEEN 1 AND 5),
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(article_id,reader_hash)
);
CREATE TABLE article_checks (
  submission_id uuid PRIMARY KEY REFERENCES submissions ON DELETE CASCADE,
  version int NOT NULL, passed boolean NOT NULL, reason text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX submission_theme_owner ON submissions(theme_id,owner_hash);
CREATE VIEW article_catalog AS
SELECT s.id,s.title,s.theme_id,t.title AS theme,t.display_order,ws.start_at,
 w.name,a.photo,a.summary,a.published_at,coalesce(r.rating,0)::float8 AS rating,
 coalesce(r.votes,0)::int AS votes
FROM articles a JOIN submissions s ON s.id=a.submission_id AND s.content_version=a.version
JOIN writers w ON w.id=s.writer_id JOIN session_themes t ON t.id=s.theme_id
JOIN writing_sessions ws ON ws.id=s.session_id
LEFT JOIN (SELECT article_id,avg(score) rating,count(*) votes FROM article_ratings GROUP BY article_id) r ON r.article_id=s.id
WHERE a.visible AND s.status IN ('submitted','reviewed');
