import { db, rows, sql, type Executor } from "./db";
import { fail, hash } from "./security";
import { textOf, type DocumentData } from "./model";

const ranking = sql`rating DESC,votes DESC,published_at DESC,id`;
export async function catalog(
  home: boolean,
  theme: string | null,
  page: number,
  e: Executor = db(),
) {
  const items = await rows(
    sql`WITH ranked AS (
 SELECT *,row_number() OVER(PARTITION BY theme_id ORDER BY ${ranking})::int AS position
 FROM article_catalog WHERE (${theme}::uuid IS NULL OR theme_id=${theme}::uuid))
 SELECT *,count(*) OVER()::int AS total FROM ranked
 WHERE (${!home} OR position<=10)
 ORDER BY ${home ? sql`start_at DESC,display_order,theme_id,position` : ranking}
 ${home ? sql`` : sql`LIMIT 20 OFFSET ${(page - 1) * 20}`}`,
    e,
  );
  const themes = home
    ? []
    : await rows(
        sql`SELECT DISTINCT theme_id,theme,start_at,display_order FROM article_catalog ORDER BY start_at DESC,display_order,theme_id`,
        e,
      );
  return { items, themes, total: items[0]?.total || 0 };
}
export async function readArticle(
  id: string,
  reader: string | null,
  e: Executor = db(),
) {
  const [article] = await rows(
    sql`SELECT c.*,
 (SELECT score FROM article_ratings WHERE article_id=c.id AND reader_hash=${reader}) AS mine,
 (SELECT json_agg(json_build_object('title',p.title,'blocks',p.content_json) ORDER BY p.page_number) FROM submission_pages p WHERE p.submission_id=c.id) AS pages,
 (SELECT json_agg(json_build_object('title',r.title,'publisher',r.publisher,'url',r.url,'accessed_at',r.accessed_at)) FROM submission_references r WHERE r.submission_id=c.id) AS refs
 FROM article_catalog c WHERE c.id=${id}`,
    e,
  );
  if (!article) fail(404, "Artikel tidak tersedia.");
  return article;
}
export async function rateArticle(
  id: string,
  reader: string,
  score: number,
  database = db(),
) {
  return database.transaction(async (tx) => {
    const [article] = await rows(
      sql`SELECT a.submission_id FROM articles a JOIN submissions s ON s.id=a.submission_id WHERE a.submission_id=${id} AND a.visible AND a.version=s.content_version AND s.status IN ('submitted','reviewed') FOR UPDATE OF a`,
      tx,
    );
    if (!article) fail(404, "Artikel tidak tersedia.");
    await rows(
      sql`INSERT INTO article_ratings(article_id,reader_hash,score) VALUES(${id},${reader},${score}) ON CONFLICT(article_id,reader_hash) DO UPDATE SET score=excluded.score,updated_at=now()`,
      tx,
    );
    const [result] = await rows(
      sql`SELECT avg(score)::float8 rating,count(*)::int votes FROM article_ratings WHERE article_id=${id}`,
      tx,
    );
    return { ...result, mine: score };
  });
}
export function articleText(doc: DocumentData) {
  return doc.pages
    .flatMap((p) =>
      p.blocks.map((b) => ("content" in b ? textOf(b.content) : "")),
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
export function signatures(doc: DocumentData) {
  const words =
    articleText(doc)
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) || [];
  const phrases = new Set<string>();
  for (let i = 0; i + 7 <= words.length; i++) {
    const key = hash(words.slice(i, i + 7).join(" ")).slice(0, 16);
    if (words.length < 150 || parseInt(key[0], 16) < 4) phrases.add(key);
  }
  return {
    fingerprint: hash(words.join(" ")),
    phrases: [...phrases].slice(0, 10000),
  };
}
export type Approval = ReturnType<typeof signatures> & {
  summary: string;
  photo: string;
  theme: string;
  instructions: string;
  description: string;
  name: string;
};
export async function duplicate(
  id: string,
  info: ReturnType<typeof signatures>,
  e: Executor,
) {
  const values = JSON.stringify(info.phrases);
  const [hit] = await rows(
    sql`WITH input AS (SELECT ARRAY(SELECT jsonb_array_elements_text(${values}::jsonb)) AS keys)
 SELECT 1 FROM articles a CROSS JOIN input i WHERE submission_id<>${id} AND
 (fingerprint=${info.fingerprint} OR (cardinality(i.keys)>=8 AND a.phrases && i.keys AND
 (SELECT count(*) FROM (SELECT unnest(a.phrases) INTERSECT SELECT unnest(i.keys)) common)>=greatest(8,cardinality(i.keys)*0.55))) LIMIT 1`,
    e,
  );
  return !!hit;
}
export async function publish(
  id: string,
  version: number,
  approval: Approval,
  tx: Executor,
  byAdmin = false,
) {
  const [meta] = await rows(
    sql`SELECT t.title,t.instructions,t.description,t.available,w.name FROM submissions s JOIN session_themes t ON t.id=s.theme_id JOIN writers w ON w.id=s.writer_id WHERE s.id=${id} FOR SHARE OF t`,
    tx,
  );
  if (!byAdmin && !meta.available) fail(409, "Tema sudah dinonaktifkan.");
  if (
    meta.title !== approval.theme ||
    meta.instructions !== approval.instructions ||
    meta.description !== approval.description ||
    meta.name !== approval.name
  )
    fail(409, "Tema atau penulis berubah. Ulangi pemeriksaan.");
  await rows(sql`SELECT pg_advisory_xact_lock(940172)`, tx);
  if (await duplicate(id, approval, tx))
    fail(
      422,
      "Ditolak karena terlalu mirip dengan artikel lain di CYWRITE. Tulis ulang dengan bahasamu sendiri.",
    );
  await rows(
    sql`INSERT INTO articles(submission_id,version,summary,photo,fingerprint,phrases)
 VALUES(${id},${version},${approval.summary},${approval.photo},${approval.fingerprint},ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(approval.phrases)}::jsonb)))
 ON CONFLICT(submission_id) DO UPDATE SET version=excluded.version,summary=excluded.summary,photo=excluded.photo,fingerprint=excluded.fingerprint,phrases=excluded.phrases,visible=true,published_at=now()`,
    tx,
  );
  await rows(
    sql`INSERT INTO article_checks(submission_id,version,passed,reason) VALUES(${id},${version},true,'Lolos') ON CONFLICT(submission_id) DO UPDATE SET version=excluded.version,passed=true,reason='Lolos',checked_at=now()`,
    tx,
  );
}
