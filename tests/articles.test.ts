import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrateDatabase } from "../scripts/database-setup";
import { type DB } from "../lib/db";
import { createDraft } from "../lib/writers";
import { getDocument, saveDocument } from "../lib/documents";
import {
  catalog,
  readArticle,
  rateArticle,
  signatures,
  duplicate,
} from "../lib/articles";
import { screen } from "../lib/moderation";
import { documentSchema } from "../lib/model";
const pg = new PGlite(),
  database = drizzle(pg) as unknown as DB;
const author = {
  name: "Aulia Putri",
  nim: "123456",
  email: "private@example.com",
  membership_status: "anggota" as const,
};
let session: string, theme: string, other: string, id: string;
const fake =
  (flags = {}) =>
  async () =>
    ({
      text: JSON.stringify({
        onTopic: true,
        plagiarism: false,
        unsafe: false,
        summary: "Ringkasan untuk pembaca.",
        ...flags,
      }),
    }) as any;
const body = async () => {
  const doc = documentSchema.parse(await getDocument(id, database));
  doc.title = "Ciri pesan palsu";
  doc.pages[0].blocks = [
    {
      type: "text",
      id: crypto.randomUUID(),
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: "Waspadai tautan palsu di kotak masuk dan periksa domain pengirim terlebih dahulu sebelum membuka pesan baru yang meminta data pribadi Anda.",
              },
            ],
          },
        ],
      },
    },
  ];
  return doc;
};
before(async () => {
  process.env.GEMINI_API_KEY = "fixture";
  await migrateDatabase({
    query: async (text, values) =>
      !values && text.split(";").filter((v) => v.trim()).length > 1
        ? (await pg.exec(text)).at(-1)!
        : pg.query(text, values),
  });
  session = (
    await pg.query<any>(
      "INSERT INTO writing_sessions(title,start_at,end_at,max_pages,status) VALUES('Sesi',now()-interval '1 hour',now()+interval '1 day',5,'open') RETURNING id",
    )
  ).rows[0].id;
  const themes = await pg.query<any>(
    "INSERT INTO session_themes(session_id,title,display_order) VALUES($1,'Phishing',0),($1,'DDoS',1) RETURNING id",
    [session],
  );
  theme = themes.rows[0].id;
  other = themes.rows[1].id;
  id = (await createDraft(author, session, theme, "writer", database)).id;
});
after(() => pg.close());
test("a draft per theme; moderation blocks all three reasons and fails closed", async () => {
  const d = await body();
  assert.notEqual(
    (await createDraft(author, session, other, "writer", database)).id,
    id,
  );
  for (const flags of [
    { onTopic: false },
    { unsafe: true },
    { plagiarism: true },
  ]) {
    await assert.rejects(
      screen(id, d, "", false, database, fake(flags)),
      (e: any) => e.status === 422,
    );
  }
  await assert.rejects(
    screen(id, d, "", false, database, async () => ({ text: "bad" }) as any),
    (e: any) => e.status === 503,
  );
  await assert.rejects(
    screen(id, d, "https://invalid.example/image.png", false, database, fake()),
    (e: any) => e.status === 422,
  );
  assert.equal((await catalog(true, null, 1, database)).items.length, 0);
  assert.equal((await getDocument(id, database)).writable, true);
});
test("successful publication protects private identity and locks only this theme", async () => {
  const d = await body(),
    pass = await screen(id, d, "", false, database, fake());
  await saveDocument(id, d, "writer", undefined, true, database, pass);
  const article = await readArticle(id, null, database);
  assert.equal(article.name, author.name);
  assert.equal(article.pages.length, 1);
  for (const key of [
    "email",
    "nim",
    "notes",
    "owner_hash",
    "membership_status",
  ])
    assert.ok(!(key in article));
  await assert.rejects(
    createDraft(author, session, theme, "writer", database),
    (e: any) => e.status === 409,
  );
  assert.ok((await createDraft(author, session, other, "writer", database)).id);
  assert.equal(
    await duplicate(crypto.randomUUID(), signatures(d), database),
    true,
  );
  assert.equal(await duplicate(id, signatures(d), database), false);
  const copy = structuredClone(d);
  (copy.pages[0].blocks[0] as any).content.content[0].content[0].text +=
    " Waspada selalu.";
  assert.equal(
    await duplicate(crypto.randomUUID(), signatures(copy), database),
    true,
  );
});
test("changing a vote replaces it, hidden articles cannot be read or rated", async () => {
  await rateArticle(id, "a", 2, database);
  assert.deepEqual(await rateArticle(id, "a", 5, database), {
    rating: 5,
    votes: 1,
    mine: 5,
  });
  assert.deepEqual(await rateArticle(id, "b", 3, database), {
    rating: 4,
    votes: 2,
    mine: 3,
  });
  assert.equal((await readArticle(id, "a", database)).mine, 5);
  await pg.exec("UPDATE articles SET visible=false");
  await assert.rejects(readArticle(id, null, database));
  await assert.rejects(rateArticle(id, "b", 5, database));
  await pg.exec("UPDATE articles SET visible=true");
});
test("home caps each theme at ten, rating precedes recency, archives paginate", async () => {
  for (const tid of [theme, other]) {
    await pg.query(
      `WITH s AS (INSERT INTO submissions(session_id,theme_id,writer_id,owner_hash,status,title)
 SELECT session_id,$1,writer_id,'demo'||i,'submitted','Demo '||i FROM submissions CROSS JOIN generate_series(1,22) i WHERE id=$2 RETURNING id,title)
 INSERT INTO articles(submission_id,version,summary,fingerprint,phrases,published_at)
 SELECT id,1,'Demo',title,'{}',now()+split_part(title,' ',2)::int*interval '1 hour' FROM s`,
      [tid, id],
    );
  }
  const home = await catalog(true, null, 1, database);
  assert.equal(home.items.length, 20);
  assert.equal(home.items[0].id, id);
  assert.equal(home.items[10].title, "Demo 22");
  const archive = await catalog(false, theme, 1, database);
  assert.equal(archive.total, 23);
  assert.equal(archive.items.length, 20);
  assert.equal((await catalog(false, theme, 2, database)).items.length, 3);
});
