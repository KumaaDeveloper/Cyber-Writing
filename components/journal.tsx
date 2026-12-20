"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  useEffect,
  useState,
  useRef,
  Suspense,
  createElement,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  PenLine,
  Star,
  ChevronRight,
  ChevronLeft,
  BookOpen,
} from "lucide-react";
import { Brand, ThemeSwitch, api, errorText, ErrorBox, Spinner } from "./ui";
import { Ink } from "./ink";
import { safeUrl, type Block, type DocumentData } from "@/lib/model";
import Diagram from "./diagram";

type CardData = {
  id: string;
  theme: string;
  theme_id: string;
  title: string;
  summary: string;
  name: string;
  photo: string;
  votes: number;
  rating: number;
  position: number;
  published_at: string;
};
type Detail = CardData & {
  mine: number | null;
  pages: DocumentData["pages"];
  refs: DocumentData["references"] | null;
};
type FeedData = {
  items: CardData[];
  themes: Pick<CardData, "theme" | "theme_id">[];
  total: number;
};
const category = (id: string, page = 1) =>
  "/artikel?theme=" + encodeURIComponent(id) + "&page=" + page;
const date = (value: string) =>
  new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
function Author({ item }: { item: CardData }) {
  return (
    <div className="byline">
      {item.photo ? (
        <img loading="lazy" src={item.photo} alt="" />
      ) : (
        <span aria-hidden>
          {item.name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0])
            .join("")
            .toUpperCase()}
        </span>
      )}
      <strong>{item.name}</strong>
    </div>
  );
}
function Stars({ item }: { item: CardData }) {
  return (
    <div
      className="rating-line"
      aria-label={
        item.rating.toFixed(1) + " dari 5, " + item.votes + " penilaian"
      }
    >
      <span className="rating-stars" aria-hidden>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n}>
            <Star size={15} />
            <i
              style={{
                width:
                  Math.max(0, Math.min(1, item.rating - n + 1)) * 100 + "%",
              }}
            >
              <Star size={15} fill="currentColor" />
            </i>
          </span>
        ))}
      </span>
      <b>{item.votes ? item.rating.toFixed(1) : "–"}</b>
      <span>({item.votes})</span>
    </div>
  );
}
function ArticleCard({
  item,
  archive = false,
}: {
  item: CardData;
  archive?: boolean;
}) {
  const best = archive && item.position <= 10 && item.votes > 0;
  return (
    <Link
      href={"/artikel/" + item.id}
      className={"story-card" + (best ? " story-best" : "")}
    >
      <div className="story-meta">
        {best ? (
          <strong>Top {item.position}</strong>
        ) : (
          <time>{date(item.published_at)}</time>
        )}
        {archive ? (
          <span className="story-topic" title={item.theme}>
            {item.theme}
          </span>
        ) : (
          <ArrowUpRight size={17} />
        )}
      </div>
      <h3>{item.title}</h3>
      <p>{item.summary}</p>
      <Author item={item} />
      <Stars item={item} />
    </Link>
  );
}
function Shelf({ items }: { items: CardData[] }) {
  const first = items[0],
    track = useRef<HTMLDivElement>(null);
  const move = (n: number) => {
    const box = track.current;
    if (box)
      box.scrollBy({
        left:
          n *
          ((box.firstElementChild?.getBoundingClientRect().width || 240) + 16),
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  };
  return (
    <section className="story-section" id={"tema-" + first.theme_id}>
      <div className="shelf-heading">
        <h2>{first.theme}</h2>
        <Link href={category(first.theme_id)}>
          Lihat semua <ArrowRight size={16} />
        </Link>
      </div>
      <div className="story-grid" ref={track}>
        {items.map((item) => (
          <ArticleCard key={item.id} item={item} />
        ))}
      </div>
      {items.length > 1 && (
        <div className="shelf-controls">
          <button onClick={() => move(-1)} aria-label="Artikel sebelumnya">
            <ChevronLeft size={18} />
          </button>
          <button onClick={() => move(1)} aria-label="Artikel berikutnya">
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </section>
  );
}
function Feed({ home }: { home: boolean }) {
  const params = useSearchParams(),
    theme = home ? "" : params.get("theme") || "",
    page = home ? 1 : Math.max(1, Number(params.get("page")) || 1);
  const [data, setData] = useState<FeedData>(),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setData(undefined);
    setError("");
    api(
      "articles?home=" +
        (home ? "1" : "0") +
        "&theme=" +
        encodeURIComponent(theme) +
        "&page=" +
        page,
    )
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [home, theme, page, retry]);
  if (error)
    return (
      <div className="journal-empty">
        <ErrorBox message={error} />
        <button onClick={() => setRetry((x) => x + 1)}>Coba lagi</button>
      </div>
    );
  if (!data) return <Spinner />;
  const groups = new Map<string, CardData[]>();
  for (const row of data.items) {
    if (!groups.has(row.theme_id)) groups.set(row.theme_id, []);
    groups.get(row.theme_id)!.push(row);
  }
  return (
    <>
      {!home && (
        <div className="archive-top">
          <h1>
            {data.themes.find((t) => t.theme_id === theme)?.theme ||
              "Semua artikel"}
            <i>.</i>
          </h1>
          <nav className="category-list" aria-label="Pilih tema">
            <Link aria-current={!theme ? "page" : undefined} href="/artikel">
              Semua
            </Link>
            {data.themes.map((t) => (
              <Link
                key={t.theme_id}
                aria-current={theme === t.theme_id ? "page" : undefined}
                href={category(t.theme_id)}
              >
                {t.theme}
              </Link>
            ))}
          </nav>
        </div>
      )}
      {home && groups.size > 1 && (
        <nav className="category-list" aria-label="Langsung ke tema">
          {[...groups].map(([id, items]) => (
            <a key={id} href={"#tema-" + id}>
              {items[0].theme}
            </a>
          ))}
        </nav>
      )}
      {!data.items.length ? (
        <div className="journal-empty">
          <BookOpen size={30} />
          <h2>
            {page > 1 ? "Halaman ini kosong" : "Belum ada artikel terbit"}
          </h2>
          <Link href={home ? "/tulis" : "/artikel"}>
            {home ? "Buka ruang menulis" : "Semua artikel"}{" "}
            <ArrowRight size={16} />
          </Link>
        </div>
      ) : home ? (
        [...groups].map(([id, items]) => <Shelf key={id} items={items} />)
      ) : (
        <>
          <div className="story-grid archive-grid">
            {data.items.map((item) => (
              <ArticleCard key={item.id} item={item} archive />
            ))}
          </div>
          {data.total > 20 && (
            <nav className="journal-pages">
              {page > 1 && (
                <Link href={category(theme, page - 1)}>← Sebelumnya</Link>
              )}
              <span>
                {page} / {Math.ceil(data.total / 20)}
              </span>
              {page * 20 < data.total && (
                <Link href={category(theme, page + 1)}>Berikutnya →</Link>
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}
function rich(n: any, key: number): ReactNode {
  if (!n) return null;
  if (n.type === "text") {
    let out: ReactNode = n.text || "";
    for (const mark of n.marks || []) {
      const attrs = mark.attrs || {};
      if (
        mark.type === "link" &&
        typeof attrs.href === "string" &&
        safeUrl(attrs.href)
      )
        out = (
          <a
            href={attrs.href}
            rel="nofollow noopener noreferrer"
            target="_blank"
          >
            {out}
          </a>
        );
      else if (
        mark.type === "textStyle" &&
        /^#[a-f0-9]{3,8}$/i.test(attrs.color)
      )
        out = <span style={{ color: attrs.color }}>{out}</span>;
      else {
        const el = (
          {
            bold: "strong",
            italic: "em",
            underline: "u",
            strike: "s",
            code: "code",
            highlight: "mark",
          } as Record<string, string>
        )[mark.type];
        if (el) out = createElement(el, null, out);
      }
    }
    return <span key={key}>{out}</span>;
  }
  if (n.type === "hardBreak") return <br key={key} />;
  if (n.type === "horizontalRule") return <hr key={key} />;
  const children = n.content?.map(rich);
  if (n.type === "table")
    return (
      <div className="reader-table" key={key}>
        <table>
          <tbody>{children}</tbody>
        </table>
      </div>
    );
  if (n.type === "taskItem")
    return (
      <li key={key}>
        {n.attrs?.checked ? "☑ " : "☐ "}
        {children}
      </li>
    );
  const tag =
    (
      {
        paragraph: "p",
        heading: "h" + Math.min(4, (Number(n.attrs?.level) || 1) + 1),
        bulletList: "ul",
        orderedList: "ol",
        taskList: "ul",
        listItem: "li",
        blockquote: "blockquote",
        codeBlock: "pre",
        tableRow: "tr",
        tableCell: "td",
        tableHeader: "th",
      } as Record<string, string>
    )[n.type] || "div";
  return createElement(
    tag,
    { key, style: { textAlign: n.attrs?.textAlign } },
    children,
  );
}
function Content({ block: b }: { block: Block }) {
  if ("content" in b)
    return <div className={"reader-" + b.type}>{rich(b.content, 0)}</div>;
  if (b.type === "divider") return <hr />;
  if (b.type === "diagram") return <Diagram source={b.source} />;
  const gallery = b.type === "gallery";
  return (
    <div className={gallery ? "reader-gallery" : ""}>
      {(gallery ? b.images : [b]).map((img) => (
        <figure
          key={img.id}
          style={
            gallery
              ? {}
              : {
                  width: b.width + "%",
                  marginInline:
                    b.align === "center"
                      ? "auto"
                      : b.align === "right"
                        ? "auto 0"
                        : "0 auto",
                }
          }
        >
          <img src={img.url} alt={img.alt} loading="lazy" />
          {img.caption && <figcaption>{img.caption}</figcaption>}
        </figure>
      ))}
    </div>
  );
}
function Reader({ id }: { id: string }) {
  const [item, setItem] = useState<Detail>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [hover, setHover] = useState(0),
    [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    api("articles/" + id)
      .then((d) => {
        if (active) setItem(d);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [id]);
  if (!item)
    return error ? (
      <div className="journal-empty">
        <ErrorBox message={error} />
        <Link href="/artikel">Semua artikel</Link>
      </div>
    ) : (
      <Spinner />
    );
  async function rate(score: number) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const r = await api("articles/" + id + "/rating", "POST", { score });
      setItem((old) => old && { ...old, ...r });
      setMessage("Penilaianmu tersimpan.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setHover(0);
    }
  }
  return (
    <article className="journal-reader">
      <Link className="theme-return" href={category(item.theme_id)}>
        <ArrowLeft size={16} />
        {item.theme}
      </Link>
      <h1>{item.title}</h1>
      <div className="reader-credit">
        <Author item={item} />
        <time>{date(item.published_at)}</time>
        <a href="#nilai">
          <Stars item={item} />
        </a>
      </div>
      <div className="reader-body">
        {item.pages.map((p, i) => (
          <section key={i}>
            {p.title &&
              !/^Halaman (pertama|tanpa judul|\d+)$/i.test(p.title) && (
                <h2>{p.title}</h2>
              )}
            {p.blocks.map((b) => (
              <Content key={b.id} block={b} />
            ))}
          </section>
        ))}
        {!!item.refs?.length && (
          <section>
            <h2>Referensi</h2>
            <ol>
              {item.refs.map((r, i) => (
                <li key={i}>
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                  >
                    {r.title}
                  </a>
                  {r.publisher && " · " + r.publisher}
                  {r.accessed_at && " · " + r.accessed_at}
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
      <div id="nilai" className="rate-box">
        <h2>{item.mine ? "Penilaianmu" : "Beri nilai artikel ini"}</h2>
        <div
          role="group"
          aria-label="Nilai artikel"
          onMouseLeave={() => setHover(0)}
        >
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              disabled={busy}
              onMouseEnter={() => setHover(n)}
              onClick={() => rate(n)}
              aria-pressed={item.mine === n}
              aria-label={n + " bintang"}
            >
              <Star
                size={30}
                fill={(hover || item.mine || 0) >= n ? "currentColor" : "none"}
              />
            </button>
          ))}
        </div>
        <p role="status">{busy ? "Menyimpan…" : message}</p>
        <ErrorBox message={error} />
      </div>
    </article>
  );
}
export function Journal({ path }: { path: string }) {
  const home = path === "/",
    id = path.split("/")[2];
  return (
    <div className="public-page journal">
      <header>
        <Brand />
        <nav>
          <Link href="/" aria-current={home ? "page" : undefined}>
            Beranda
          </Link>
          <Link href="/artikel" aria-current={!home ? "page" : undefined}>
            Artikel
          </Link>
        </nav>
        <Link className="write-link" href="/tulis">
          <PenLine size={16} />
          Tulis
        </Link>
        <ThemeSwitch />
      </header>
      <main>
        {home && (
          <section className="simple-home journal-intro">
            <div className="simple-session">
              <h1>
                Jelajahi
                <br />
                dunia siber<i>.</i>
              </h1>
              <p>
                Tulisan seputar keamanan siber dari komunitas KSM Cyber Security
                UPNVJ.
              </p>
              <Link href="/artikel" className="explore">
                Semua artikel <ArrowUpRight size={18} />
              </Link>
            </div>
            <Ink />
          </section>
        )}
        <Suspense fallback={<Spinner />}>
          {id ? <Reader id={id} /> : <Feed home={home} />}
        </Suspense>
      </main>
      <footer className="colophon">
        <span>KSM Cyber Security</span>
        <span>UPN Veteran Jakarta</span>
      </footer>
    </div>
  );
}
