import {catalog,readArticle,rateArticle,publish} from "@/lib/articles";
import {screen} from "@/lib/moderation";
import { configurationError } from "@/lib/config-errors";
import { checkGeminiConnection } from "@/lib/gemini-transport";
import { writerAccess, createDraft } from "@/lib/writers";
import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import sharp from "sharp";
import { db, rows, sql } from "@/lib/db";
import {
  AppError,
  fail,
  owner,
  optionalOwner,
  admin,
  setAdminSession,
  logout,
  checkOrigin,
  limit,
  clientIP,
  audit,
  readJson,
} from "@/lib/security";
import {
  identitySchema,
  sessionSchema,
  documentSchema,
  sessionOpen,
} from "@/lib/model";
import {
  authorizeDocument,
  getDocument,
  saveDocument,
  lockDocument,
} from "@/lib/documents";
import { cachedPageReview, checkPage, listPageReviews, reviewSummaryJoin } from "@/lib/reviews";
import { decoratePageReviews } from "@/lib/page-reviews";
import { queueAssetDeletion, cleanDeletedAssets } from "@/lib/assets";
import { imageUploadError, MAX_IMAGE_BYTES, MAX_IMAGE_REQUEST_BYTES } from "@/lib/uploads";
import { changeSessionStatus, removeOrCloseSession } from "@/lib/sessions";
import { cleanupExpiredDrafts } from "@/lib/maintenance";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
const uuid = (value: string) => z.uuid().parse(value);
const json = (v: unknown, status = 200) =>
  NextResponse.json(v, { status, headers: { "Cache-Control": "no-store" } });
async function handler(
  req: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  try {
    checkOrigin(req);
    const { path } = await context.params;
    const [area, id, action] = path;
    const method = req.method;
    if (area === "maintenance" && method === "GET") {
      const secret = process.env.CRON_SECRET;
      if (!secret || secret.length < 32) fail(503, "CRON_SECRET belum dikonfigurasi.");
      const supplied = Buffer.from(req.headers.get("authorization") || "");
      const expected = Buffer.from("Bearer " + secret);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) fail(401, "Akses ditolak.");
      let deleted = 0;
      for (let batch = 0; batch < 10; batch++) {
        const count = await cleanupExpiredDrafts();
        deleted += count;
        if (count < 100) break;
      }
      await cleanDeletedAssets().catch(() => {});
      return json({ deleted });
    }
    if(area==="articles"){
      const params=new URL(req.url).searchParams
      if(!id&&method==="GET"){
        if(!process.env.DATABASE_URL)return json({items:[],themes:[],total:0})
        const theme=params.get("theme")
        return json(await catalog(params.get("home")==="1",theme?uuid(theme):null,z.coerce.number().int().min(1).max(100000).parse(params.get("page")||1)))
      }
      if(id&&method==="GET")return json(await readArticle(uuid(id),await optionalOwner()))
      if(id&&action==="rating"&&method==="POST"){
        const {score}=z.object({score:z.number().int().min(1).max(5)}).parse(await readJson(req))
        const reader=await owner(true)
        await limit("vote:"+reader,60,600)
        await limit("vote-ip:"+clientIP(req),300,600)
        return json(await rateArticle(uuid(id),reader,score))
      }
    }
    if (area === "public" && method === "GET") {
      if (!process.env.DATABASE_URL)
        return json({ session: null, configured: false });
      const browser=await optionalOwner()
      const [sessions, [setting], access] = await Promise.all([
        rows(sql`SELECT w.*, COALESCE((SELECT json_agg(to_jsonb(t)||jsonb_build_object('used',EXISTS(SELECT 1 FROM article_claims c WHERE c.theme_id=t.id AND c.owner_hash=${browser} AND NOT EXISTS(SELECT 1 FROM submissions u WHERE u.id=c.submission_id AND u.status='revision'))) ORDER BY t.display_order)
          FROM session_themes t WHERE t.session_id=w.id),'[]'::json) AS themes
          FROM writing_sessions w WHERE w.status<>'closed' AND w.start_at<=now()
          AND w.end_at>now() ORDER BY w.start_at LIMIT 1`),
        rows(sql`SELECT value FROM settings WHERE key='nim_pattern'`),
        writerAccess(browser),
      ]);
      return json({configured:true,nim_pattern:setting?.value,writer_access:access,session:sessions[0] ?? null});
    }
    if (area === "auth") {
      if (method === "GET") return json({ admin: await admin() });
      if (id === "logout" && method === "POST") {
        await logout();
        return json({ ok: true });
      }
      if (id === "login" && method === "POST") {
        await limit("login:" + clientIP(req), 10, 900);
        const body = z
          .object({
            username: z.string().min(1).max(100),
            password: z.string().min(1).max(200),
          })
          .parse(await readJson(req));
        if (Buffer.byteLength(body.password, "utf8") > 72)
          fail(401, "Username atau kata sandi salah.");
        const [a] = await rows(
          sql`SELECT * FROM admins WHERE username=${body.username}`,
        );
        if (!a) {
          const [configured] = await rows(
            sql`SELECT EXISTS(SELECT 1 FROM admins) AS ready`,
          );
          if (!configured.ready)
            fail(
              503,
              "Akun admin belum dibuat. Isi ADMIN_BOOTSTRAP_PASSWORD di Vercel lalu Redeploy versi terbaru.",
            );
        }
        const fallback =
          "$2b$12$JkxykcXKAF7W9y/Lz5gUceWVf3NQYnTRf7Nc4e7LH7hAKUZOaV7rG";
        const valid = await bcrypt.compare(
          body.password,
          a?.password_hash || fallback,
        );
        if (!a || !valid) fail(401, "Username atau kata sandi salah.");
        await setAdminSession(a.id);
        return json({ ok: true });
      }
    }
    if (area === "drafts") {
      const ownerHash = await owner(method === "POST" && !id);
      // Single-document reads and writes already enforce the TTL in getDocument / lockDocument.
      if (!id && await cleanupExpiredDrafts()) await cleanDeletedAssets().catch(() => {});
      if (method === "GET" && !id) {
        return json({
          writer_access: await writerAccess(ownerHash),
          drafts: await rows(
            sql`SELECT s.id,s.title,s.status,s.submitted_at,s.updated_at,ws.title AS session_title FROM submissions s JOIN writing_sessions ws ON ws.id=s.session_id WHERE owner_hash=${ownerHash} AND (s.status<>'draft' OR s.updated_at>now()-interval '24 hours') ORDER BY s.updated_at DESC LIMIT 30`,
          ),
        });
      }
      if (method === "POST" && !id) {
        await limit("draft:" + ownerHash, 12, 3600);
        await limit("draft-ip:" + clientIP(req), 30, 3600);
        const b = z
          .object({
            identity: identitySchema,
            session_id: z.uuid(),
            theme_id: z.uuid(),
          })
          .parse(await readJson(req));
        const result = await createDraft(
          b.identity,
          b.session_id,
          b.theme_id,
          ownerHash,
        );
        return json(result, 201);
      }
      uuid(id);
      await authorizeDocument(id, ownerHash);
      if (method === "GET") return json(await getDocument(id));
      if (method === "PUT" || (method === "POST" && action === "submit")) {
        await limit("save:" + ownerHash, 240, 60);
        const input=await readJson(req)
        const doc=documentSchema.parse(input)
        if(method==="POST"&&action==="submit"){
          await limit("submit:"+ownerHash,12,3600)
          await limit("submit-ip:"+clientIP(req),100,3600)
          const photo=z.object({photo:z.string().max(2000).optional()}).parse(input).photo||""
          const [existing]=await rows(sql`SELECT id FROM article_catalog WHERE id=${id}`)
          if(existing)return json({status:"submitted",id})
          const approval=await screen(id,doc,photo)
          return json(await saveDocument(id,doc,ownerHash,undefined,true,db(),approval))
        }
        return json(await saveDocument(id,doc,ownerHash))
      }
      if (method === "DELETE") {
        await db().transaction(async (tx) => {
          const { s } = await lockDocument(id, tx, ownerHash);
          await queueAssetDeletion(id, tx);
          await rows(sql`DELETE FROM submissions WHERE id=${id}`, tx);
          await rows(sql`DELETE FROM writers WHERE id=${s.writer_id}`, tx);
        });
        await cleanDeletedAssets().catch(() => {});
        return json({ ok: true });
      }
    }
    if (area === "upload" && method === "POST") {
      // Authorize and reserve asset quota under the same row lock as writer edits.
      const id = uuid(new URL(req.url).searchParams.get("id") || "");
      let adminId: string | undefined, ownerHash: string | undefined;
      if (new URL(req.url).searchParams.get("admin") === "1")
        adminId = (await admin()).id;
      else ownerHash = await owner();
      await limit("upload:" + (adminId || ownerHash), 40, 3600);
      if (
        !process.env.CLOUDINARY_API_SECRET ||
        !process.env.CLOUDINARY_CLOUD_NAME ||
        !process.env.CLOUDINARY_API_KEY
      )
        fail(503, "Penyimpanan gambar belum dikonfigurasi.");
      if (Number(req.headers.get("content-length") || 0) > MAX_IMAGE_REQUEST_BYTES)
        fail(413, "Ukuran gambar maksimal 2 MB.");
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return fail(400, "Pilih gambar untuk diunggah.");
      const uploadError = imageUploadError(file);
      if (uploadError) fail(file.size > MAX_IMAGE_BYTES ? 413 : 400, uploadError);
      const input = Buffer.from(await (file as File).arrayBuffer());
      const metadata = await sharp(input, {
        limitInputPixels: 25000000,
      }).metadata();
      if (!["png", "jpeg", "webp"].includes(metadata.format || ""))
        fail(400, "Isi file bukan gambar yang didukung.");
      const portrait = new URL(req.url).searchParams.get("portrait")==="1";
      const buffer = await sharp(input, { limitInputPixels: 25000000 })
        .rotate()
        .resize({
          width: portrait?256:2400,
          height: portrait?256:2400,
          fit: portrait?"cover":"inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 85 })
        .toBuffer();
      cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
        secure: true,
      });
      const assetId = randomUUID(),
        storageKey = `cyber-writing/${id}/${assetId}`;
      await db().transaction(async (tx) => {
        await lockDocument(id, tx, ownerHash);
        const [r] = await rows(
          sql`SELECT count(*)::int AS n FROM uploaded_assets WHERE submission_id=${id}`,
          tx,
        );
        if (r.n >= 60) fail(400, "Batas 60 unggahan per tulisan tercapai.");
        await rows(
          sql`INSERT INTO uploaded_assets(id,submission_id,public_url,storage_key,mime_type,file_size) VALUES(${assetId},${id},'',${storageKey},'image/webp',${buffer.length})`,
          tx,
        );
      });
      try {
        const uploaded = await new Promise<any>((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { public_id: storageKey, resource_type: "image", overwrite: false },
            (err, result) => (err ? reject(err) : resolve(result)),
          );
          stream.end(buffer);
        });
        await db().transaction(async (tx) => {
          await lockDocument(id, tx, ownerHash);
          await rows(
            sql`UPDATE uploaded_assets SET public_url=${uploaded.secure_url} WHERE id=${assetId}`,
            tx,
          );
        });
        return json({ url: uploaded.secure_url });
      } catch (e) {
        await cloudinary.uploader.destroy(storageKey).catch(() => {});
        await rows(sql`DELETE FROM uploaded_assets WHERE id=${assetId}`);
        throw e;
      }
    }
    if (area === "admin") {
      const a = await admin();
      const resource = id;
      const target = action;
      const sub = path[3];
      if(resource==="articles"){
        if(method==="GET"&&!target){
          const params=new URL(req.url).searchParams
          const page=z.coerce.number().int().min(1).max(100000).parse(params.get("page")||1)
          const filter=params.get("status")||""
          const search="%"+(params.get("q")||"").slice(0,100)+"%"
          const items=await rows(sql`WITH data AS (SELECT s.id,s.title,w.name,t.title AS theme,s.updated_at,
           CASE WHEN c.passed=false AND c.version=s.content_version THEN 'rejected'
                WHEN a.version=s.content_version AND a.visible AND s.status IN ('submitted','reviewed') THEN 'visible'
                WHEN a.version=s.content_version AND NOT a.visible THEN 'hidden' ELSE 'pending' END AS state,
           s.status IN ('submitted','reviewed') AS eligible, CASE WHEN c.version=s.content_version THEN c.reason END AS reason,
           (SELECT count(*)::int FROM article_ratings WHERE article_id=s.id) AS votes,
           (SELECT round(avg(score),1) FROM article_ratings WHERE article_id=s.id) AS rating
           FROM submissions s JOIN writers w ON w.id=s.writer_id JOIN session_themes t ON t.id=s.theme_id
           LEFT JOIN articles a ON a.submission_id=s.id LEFT JOIN article_checks c ON c.submission_id=s.id
           WHERE (s.status IN ('submitted','reviewed') OR a.submission_id IS NOT NULL OR c.submission_id IS NOT NULL)
           AND (s.title ILIKE ${search} OR w.name ILIKE ${search} OR t.title ILIKE ${search}))
           SELECT *,count(*) OVER()::int total FROM data WHERE (${filter}='' OR state=${filter}) ORDER BY updated_at DESC,id LIMIT 20 OFFSET ${(page-1)*20}`)
          return json({items,total:items[0]?.total||0})
        }
        uuid(target)
        if(method==="PATCH"){
          const {visible}=z.object({visible:z.boolean()}).parse(await readJson(req))
          await db().transaction(async tx=>{
            const {s}=await lockDocument(target,tx)
            if(visible&&!['submitted','reviewed'].includes(s.status))fail(409,"Tulisan sedang direvisi.")
            const updated=await rows(sql`UPDATE articles SET visible=${visible} WHERE submission_id=${target} AND version=${s.content_version} RETURNING submission_id`,tx)
            if(!updated.length)fail(409,"Periksa ulang tulisan ini sebelum terbit.")
            await audit(a.id,visible?"article.show":"article.hide",target,tx)
          })
          return json({ok:true})
        }
        if(method==="POST"&&sub==="publish"){
          await limit("publish:"+a.id,60,3600)
          const doc=documentSchema.parse(await getDocument(target))
          const [old]=await rows(sql`SELECT photo FROM articles WHERE submission_id=${target}`)
          const approval=await screen(target,doc,old?.photo||"",true)
          await db().transaction(async tx=>{
            const {s}=await lockDocument(target,tx)
            if(s.content_version!==doc.version||!['submitted','reviewed'].includes(s.status))fail(409,"Tulisan sudah berubah.")
            await rows(sql`INSERT INTO article_claims(theme_id,owner_hash,submission_id) VALUES(${s.theme_id},${s.owner_hash},${target}) ON CONFLICT DO NOTHING`,tx)
            await publish(target,doc.version,approval,tx,true)
            await audit(a.id,"article.publish",target,tx)
          })
          return json({ok:true})
        }
      }
      if (resource === "dashboard" && method === "GET") {
        const [stats] = await rows(
          sql`SELECT
            (SELECT row_to_json(current_ws) FROM (
              SELECT ws.id,ws.title,ws.end_at,ws.max_pages,
                (SELECT count(*) FROM session_themes t WHERE t.session_id=ws.id) AS theme_count
              FROM writing_sessions ws
              WHERE ws.status<>'closed' AND ws.start_at<=now() AND ws.end_at>now()
              ORDER BY ws.start_at LIMIT 1
            ) current_ws) AS current_session,
            (SELECT coalesce(json_agg(item ORDER BY item.updated_at DESC),'[]'::json) FROM (
              SELECT s.id,s.title,s.status,s.is_starred,s.updated_at,w.name,t.title AS theme_title
              FROM submissions s JOIN writers w ON w.id=s.writer_id
              JOIN session_themes t ON t.id=s.theme_id
              WHERE s.status<>'draft' OR s.updated_at>now()-interval '24 hours'
              ORDER BY s.updated_at DESC LIMIT 5
            ) item) AS recent,
            (SELECT count(*)::int FROM writing_sessions) AS sessions,(SELECT count(*)::int FROM writing_sessions WHERE status<>'closed' AND start_at<=now() AND end_at>now()) AS active,(SELECT count(DISTINCT w.nim)::int FROM writers w WHERE EXISTS(SELECT 1 FROM submissions live WHERE live.writer_id=w.id AND (live.status<>'draft' OR live.updated_at>now()-interval '24 hours'))) AS writers,count(*)::int AS submissions,count(*) FILTER(WHERE status='draft')::int AS drafts,count(*) FILTER(WHERE status='submitted')::int AS submitted,count(*) FILTER(WHERE is_starred)::int AS starred,(SELECT count(DISTINCT r.submission_id)::int FROM ai_reviews r JOIN submissions live ON live.id=r.submission_id WHERE live.status<>'draft' OR live.updated_at>now()-interval '24 hours') AS reviewed FROM submissions WHERE status<>'draft' OR updated_at>now()-interval '24 hours'`,
        );
        return json(stats);
      }
      if (await cleanupExpiredDrafts()) await cleanDeletedAssets().catch(() => {});
      if (resource === "sessions") {
        if (method === "PATCH") {
          uuid(target);
          const body = z.object({ status: z.enum(["open", "closed"]) }).strict().parse(await readJson(req));
          return json(await changeSessionStatus(target, body.status, a.id));
        }
        if (method === "GET") {
          const all = await rows(
            sql`SELECT ws.*,coalesce((SELECT json_agg(st ORDER BY st.display_order) FROM session_themes st WHERE st.session_id=ws.id),'[]'::json) AS themes,(SELECT count(*)::int FROM submissions s WHERE s.session_id=ws.id AND (s.status<>'draft' OR s.updated_at>now()-interval '24 hours')) AS count FROM writing_sessions ws ORDER BY start_at DESC`,
          );
          return json(all);
        }
        if (method === "POST" || method === "PUT") {
          const b = sessionSchema.parse(await readJson(req));
          const sid = target ? uuid(target) : randomUUID();
          await db().transaction(async (tx) => {
            await rows(sql`SELECT pg_advisory_xact_lock(940163)`, tx);
            if (target) {
              const [current] = await rows(
                sql`SELECT id FROM writing_sessions WHERE id=${sid} FOR UPDATE`,
                tx,
              );
              if (!current) fail(404, "Sesi tidak ditemukan.");
            }
            if (b.status !== "closed") {
              const conflicts = await rows(
                sql`SELECT id FROM writing_sessions WHERE id<>${sid} AND status<>'closed' AND start_at<${b.end_at}::timestamptz AND end_at>${b.start_at}::timestamptz`,
                tx,
              );
              if (conflicts.length)
                fail(
                  409,
                  "Jadwal bertabrakan dengan sesi lain. Tutup sesi tersebut atau ubah jadwal.",
                );
            }
            if (target) {
              const [max] = await rows(
                sql`SELECT coalesce(max(n),0)::int AS n FROM (SELECT count(*) AS n FROM submission_pages p JOIN submissions s ON s.id=p.submission_id WHERE s.session_id=${sid} GROUP BY s.id) x`,
                tx,
              );
              if (max.n > b.max_pages)
                fail(
                  400,
                  "Batas halaman lebih kecil daripada tulisan yang sudah ada.",
                );
            }
            await rows(
              sql`INSERT INTO writing_sessions(id,title,description,start_at,end_at,max_pages,status) VALUES(${sid},${b.title},${b.description},${b.start_at},${b.end_at},${b.max_pages},${b.status}) ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,start_at=excluded.start_at,end_at=excluded.end_at,max_pages=excluded.max_pages,status=excluded.status,updated_at=now()`,
              tx,
            );
            const old = await rows(
              sql`SELECT id FROM session_themes WHERE session_id=${sid}`,
              tx,
            );
            for (const t of b.themes)
              if (t.id && !old.some((x) => x.id === t.id))
                fail(400, "Tema tidak berasal dari sesi ini.");
            for (const t of old)
              if (!b.themes.some((x) => x.id === t.id)) {
                const refs = await rows(
                  sql`SELECT id FROM submissions WHERE theme_id=${t.id} LIMIT 1`,
                  tx,
                );
                if (refs.length)
                  fail(
                    400,
                    "Tema sudah digunakan. Nonaktifkan tema tanpa menghapusnya.",
                  );
                await rows(
                  sql`DELETE FROM session_themes WHERE id=${t.id}`,
                  tx,
                );
              }
            // Update retained themes in place; slots stay stable in the session form.
            for (let i = 0; i < b.themes.length; i++) {
              const t = b.themes[i];
              await rows(
                sql`INSERT INTO session_themes(id,session_id,title,description,instructions,available,display_order) VALUES(${t.id || randomUUID()},${sid},${t.title},${t.description},${t.instructions},${t.available},${i}) ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,instructions=excluded.instructions,available=excluded.available,display_order=excluded.display_order`,
                tx,
              );
            }
            await audit(
              a.id,
              target ? "session.update" : "session.create",
              sid,
              tx,
            );
          });
          return json({ id: sid });
        }
        if (method === "DELETE") {
          uuid(target);
          return json(await removeOrCloseSession(target, a.id));
        }
      }
      if (resource === "submissions") {
        if (!target && method === "GET") {
          const u = new URL(req.url),
            q = (u.searchParams.get("q") || "").slice(0, 100),
            session = u.searchParams.get("session") || "",
            status = u.searchParams.get("status") || "",
            theme = u.searchParams.get("theme") || "",
            star = u.searchParams.get("star") === "1",
            ai = u.searchParams.get("ai") === "1";
          const page = Math.max(
            1,
            Math.min(100000, Number(u.searchParams.get("page")) || 1),
          );
          const where = sql`(${q}='' OR w.name ILIKE ${"%" + q + "%"} OR w.nim ILIKE ${"%" + q + "%"}) AND (${session}='' OR s.session_id::text=${session}) AND (${status}='' OR s.status=${status}) AND (${theme}='' OR t.title=${theme}) AND (NOT ${star} OR s.is_starred) AND (NOT ${ai} OR r.id IS NOT NULL) AND (s.status<>'draft' OR s.updated_at>now()-interval '24 hours')`;
          const data = await rows(
            sql`SELECT s.id,s.title,s.status,s.is_starred,s.updated_at,s.content_version,w.name,w.nim,w.membership_status,w.department,t.title AS theme_title,ws.title AS session_title,r.status AS ai_status,r.content_version AS ai_version,(SELECT count(*)::int FROM submission_pages p WHERE p.submission_id=s.id) AS pages,(SELECT count(DISTINCT p.id)::int FROM submission_pages p JOIN ai_reviews ar ON ar.page_id=p.id WHERE p.submission_id=s.id) AS ai_checked_pages,count(*) OVER()::int AS total FROM submissions s JOIN writers w ON w.id=s.writer_id JOIN session_themes t ON t.id=s.theme_id JOIN writing_sessions ws ON ws.id=s.session_id ${reviewSummaryJoin} WHERE ${where} ORDER BY s.updated_at DESC LIMIT 15 OFFSET ${(page - 1) * 15}`,
          );
          return json({ items: data, total: data[0]?.total || 0, page });
        }
        uuid(target);
        if (method === "GET") {
          if (sub === "history")
            return json(
              await rows(
                sql`SELECT id,content_version,actor,created_at FROM submission_revisions WHERE submission_id=${target} ORDER BY created_at DESC LIMIT 50`,
              ),
            );
          const doc = await getDocument(target);
          return json({
            ...doc,
            reviews: await listPageReviews(doc),
          });
        }
        if (method === "PUT")
          return json(
            await saveDocument(
              target,
              documentSchema.parse(await readJson(req)),
              undefined,
              a.id,
            ),
          );
        if (method === "PATCH") {
          const b = z
            .object({
              is_starred: z.boolean().optional(),
              status: z
                .enum(["draft", "submitted", "revision", "reviewed"])
                .optional(),
            })
            .parse(await readJson(req));
          await db().transaction(async (tx) => {
            await lockDocument(target, tx);
            if (b.is_starred !== undefined)
              await rows(
                sql`UPDATE submissions SET is_starred=${b.is_starred} WHERE id=${target}`,
                tx,
              );
            if (b.status==="revision"||b.status==="draft")
              await rows(sql`UPDATE articles SET visible=false WHERE submission_id=${target}`,tx)
            if (b.status)
              await rows(
                sql`UPDATE submissions SET status=${b.status},updated_at=now() WHERE id=${target}`,
                tx,
              );
            await audit(a.id, "submission.status", target, tx);
          });
          return json({ ok: true });
        }
        if (method === "POST" && sub === "notes") {
          const b = z
            .object({
              note: z.string().trim().min(1).max(5000),
              page_id: z.uuid().nullable(),
            })
            .parse(await readJson(req));
          await getDocument(target);
          if (b.page_id) {
            const p = await rows(
              sql`SELECT id FROM submission_pages WHERE id=${b.page_id} AND submission_id=${target}`,
            );
            if (!p.length) fail(400, "Halaman tidak valid.");
          }
          await rows(
            sql`INSERT INTO admin_notes(submission_id,admin_id,page_id,note) VALUES(${target},${a.id},${b.page_id},${b.note})`,
          );
          await audit(a.id, "submission.note", target);
          return json({ ok: true });
        }
        if (method === "POST" && sub === "review") {
          const doc = await getDocument(target);
          const b = z
            .object({ page_id: z.uuid(), force: z.boolean().optional() })
            .parse(await readJson(req));
          const cached = !b.force && await cachedPageReview(doc, b.page_id);
          if (!cached) {
            await limit("ai:" + a.id, 90, 3600);
            await limit("ai-doc:" + target + ":" + b.page_id, 2, 60);
          }
          const r = await checkPage(doc, b.page_id, { force: b.force });
          if (!cached) await audit(a.id, "submission.review.page", b.page_id);
          return json(decoratePageReviews(await getDocument(target), [r])[0]);
        }
        if (method === "DELETE") {
          await db().transaction(async (tx) => {
            const { s } = await lockDocument(target, tx);
            await queueAssetDeletion(target, tx);
            await rows(sql`DELETE FROM submissions WHERE id=${target}`, tx);
            await rows(sql`DELETE FROM writers WHERE id=${s.writer_id}`, tx);
            await audit(a.id, "submission.delete", target, tx);
          });
          await cleanDeletedAssets().catch(() => {});
          return json({ ok: true });
        }
      }
      if (resource === "settings") {
        if (method === "POST" && target === "gemini-check") {
          await limit("gemini-check:" + a.id, 6, 600);
          return json(await checkGeminiConnection());
        }

        if (method === "GET")
          return json({
            username: a.username,
            settings: await rows(sql`SELECT * FROM settings`),
            integrations: {
              database: !!process.env.DATABASE_URL,
              gemini: !!process.env.GEMINI_API_KEY,
              images: !!(
                process.env.CLOUDINARY_API_SECRET &&
                process.env.CLOUDINARY_CLOUD_NAME &&
                process.env.CLOUDINARY_API_KEY
              ),
            },
            audit: await rows(
              sql`SELECT action,target_id,created_at FROM audit_log ORDER BY created_at DESC LIMIT 30`,
            ),
          });
        if (method === "PUT") {
          const b = z
            .object({
              currentPassword: z.string().max(200),
              newPassword: z.string().min(12).max(200),
            })
            .parse(await readJson(req));
          if (Buffer.byteLength(b.newPassword, "utf8") > 72)
            fail(400, "Kata sandi maksimal 72 byte UTF-8.");
          await limit("password:" + a.id, 5, 900);
          const [record] = await rows(
            sql`SELECT password_hash FROM admins WHERE id=${a.id}`,
          );
          if (!(await bcrypt.compare(b.currentPassword, record.password_hash)))
            fail(400, "Kata sandi saat ini salah.");
          await db().transaction(async (tx) => {
            await rows(
              sql`UPDATE admins SET password_hash=${await bcrypt.hash(b.newPassword, 12)} WHERE id=${a.id}`,
              tx,
            );
            await rows(
              sql`DELETE FROM admin_sessions WHERE admin_id=${a.id}`,
              tx,
            );
            await audit(a.id, "admin.password", a.id, tx);
          });
          await setAdminSession(a.id);
          return json({ ok: true });
        }
        if (method === "PATCH") {
          // Constrain configurable NIM rules to numeric length bounds; no arbitrary regex/ReDoS.
          const b = z
            .object({
              min: z.number().int().min(5).max(20).optional(),
              max: z.number().int().min(5).max(20).optional(),
              cooldown_hours: z.number().int().min(0).max(8760).optional(),
            })
            .refine(
              (v) =>
                (v.min === undefined) === (v.max === undefined) &&
                (v.min === undefined || v.max! >= v.min) &&
                (v.min !== undefined || v.cooldown_hours !== undefined),
              "Pengaturan tidak valid.",
            )
            .parse(await readJson(req));
          if (b.min !== undefined)
            await rows(
              sql`UPDATE settings SET value=${`^[0-9]{${b.min},${b.max}}$`} WHERE key='nim_pattern'`,
            );
          if (b.cooldown_hours !== undefined) {
            await rows(
              sql`INSERT INTO settings(key,value) VALUES('writer_cooldown_hours',${String(b.cooldown_hours)}) ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
            );
            await audit(
              a.id,
              "settings.writer_cooldown",
              "writer_cooldown_hours",
            );
          }
          return json({ ok: true });
        }
      }
    }
    return json({ error: "Endpoint tidak ditemukan." }, 404);
  } catch (e) {
    if (e instanceof AppError) return json({ error: e.message }, e.status);
    if (e instanceof z.ZodError)
      return json(
        {
          error: e.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        },
        400,
      );
    const diagnostic = configurationError(e);
    if (diagnostic) {
      console.error("[api]", diagnostic.code);
      return json({ error: diagnostic.error }, diagnostic.status);
    }
    console.error("[api]", e instanceof Error ? e.name : "Unknown error");
    return json(
      {
        error:
          "Permintaan gagal diproses. Periksa konfigurasi layanan atau coba kembali.",
      },
      500,
    );
  }
}
export {
  handler as GET,
  handler as POST,
  handler as PUT,
  handler as PATCH,
  handler as DELETE,
};
