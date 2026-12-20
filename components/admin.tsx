"use client";
import {ArticleAdmin} from "./article-admin";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import {
  CalendarDays,
  ArrowLeft, ArrowRight,
  ArrowUpRight,
  Layers,
  FileText,
  Users,
  Star,
  Sparkles,
  Settings,
  LayoutDashboard,
  LogOut,
  Plus,
  Search,
  Menu,
  X,
  Clock,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  LockKeyhole,
  Check,
  Activity,
} from "lucide-react";
import {
  type SessionData,
  type Theme,
  sessionOpen,
  statusLabel,
} from "@/lib/model";
import {
  ThemeSwitch, Brand,
  Button,
  Modal,
  Spinner,
  Empty,
  ErrorBox,
  api,
  APIError,
  errorText,
  date,
} from "./ui";
import Workspace from "./workspace";
import { PasswordInput } from "./password-input";
import { wibDateToISO } from "@/lib/session-dates";
export default function Admin() {
  const path = usePathname(),
    router = useRouter();
  const [auth, setAuth] = useState<any>(undefined),
    [error, setError] = useState(""),
    [drawer, setDrawer] = useState(false);
  useEffect(() => {
    api("auth")
      .then((d) => setAuth(d.admin))
      .catch((e) => {
        setAuth(null);
        if (!(e instanceof APIError && e.status === 401))
          setError(errorText(e));
      });
  }, []);
  if (auth === undefined) return <Spinner />;
  if (!auth)
    return (
      <AdminLogin
        error={error}
        onLogin={(a) => {
          setAuth(a);
          router.push("/admin/dashboard");
        }}
      />
    );
  const docId = path.split("/")[3];
  const requestedSection = path.split("/")[2] || "dashboard";
  const section =
    requestedSection === "submissions" && !docId
      ? "sessions"
      : requestedSection;
  const sessionSubmissions =
    section === "sessions" && !!docId && path.split("/")[4] === "submissions";
  if (section === "submissions" && docId) return <Workspace id={docId} admin />;
  const nav = [
    ["dashboard", LayoutDashboard, "Dashboard"],
    ["articles", FileText, "Artikel"],
    ["sessions", Layers, "Kelola sesi"],
    ["starred", Star, "Berbintang"],
    ["ai-reviews", Sparkles, "Pemeriksaan AI"],
    ["settings", Settings, "Pengaturan"],
  ] as const;
  return (
    <div className="admin-shell">
      {drawer && (
        <button
          className="drawer-shade"
          aria-label="Tutup menu"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside className={"admin-sidebar " + (drawer ? "open" : "")}>
        <Brand />
        <div className="admin-nav-label">ADMIN</div>
        <nav>
          {nav.map(([key, I, label]) => (
            <Link
              key={key}
              className={section === key ? "active" : ""}
              href={"/admin/" + key}
              onClick={() => setDrawer(false)}
            >
              <I size={18} />
              {label}
              {section === key && <span className="red-dot" />}
            </Link>
          ))}
        </nav>
        <div className="admin-sidebar-bottom">
          <div className="admin-avatar">A</div>
          <div>
            <strong>{auth.username}</strong>
            <small>Administrator</small>
          </div>
          <button
            className="icon-button"
            aria-label="Keluar"
            onClick={async () => {
              try {
                await api("auth/logout", "POST");
                setAuth(null);
                router.push("/admin");
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main className="admin-main">
        <header className="admin-topbar">
          <div>
            <button
              className="icon-button mobile-only"
              aria-label="Buka menu"
              onClick={() => setDrawer(true)}
            >
              <Menu />
            </button>
            <Brand/>
            <span className="admin-date"><CalendarDays size={16}/>{new Intl.DateTimeFormat("id-ID",{weekday:"long", day:"numeric",month:"long",year:"numeric",timeZone:"Asia/Jakarta"}).format(new Date())}</span>
          </div>
          <ThemeSwitch/>
        </header>
        <div className="admin-content">
          <ErrorBox message={error} />
          {section === "dashboard" ? (
            <Dashboard />
          ) : section === "articles" ? <ArticleAdmin/> : section === "sessions" ? (
            sessionSubmissions ? (
              <SubmissionList
                key={docId}
                starred={false}
                ai={false}
                fixedSession={docId}
              />
            ) : (
              <Sessions autoCreate={docId === "new"} />
            )
          ) : section === "settings" ? (
            <AdminSettings />
          ) : (
            <SubmissionList
              key={section}
              starred={section === "starred"}
              ai={section === "ai-reviews"}
            />
          )}
        </div>
      </main>
    </div>
  );
}
function AdminLogin({
  onLogin,
  error: initialError,
}: {
  onLogin: (a: any) => void;
  error: string;
}) {
  const [error, setError] = useState(initialError),
    [busy, setBusy] = useState(false);
  const { register, handleSubmit } = useForm<{
    username: string;
    password: string;
  }>();
  return (
    <div className="plain-admin-login">
      <header>
        <Brand /><ThemeSwitch/>
      </header>
      <main className="plain-login-form">
        <form
          onSubmit={handleSubmit(async (v) => {
            setBusy(true);
            setError("");
            try {
              await api("auth/login", "POST", v);
              const a = await api("auth");
              onLogin(a.admin);
            } catch (e) {
              setError(errorText(e));
            } finally {
              setBusy(false);
            }
          })}
        >
          <h1>Masuk admin</h1>
          <ErrorBox message={error} />
          <label>
            Username
            <input
              autoComplete="username"
              placeholder="admin"
              required
              {...register("username")}
            />
          </label>
          <label>
            Kata sandi
            <PasswordInput
              type="password"
              autoComplete="current-password"
              placeholder="Masukkan kata sandi"
              required
              {...register("password")}
            />
          </label>
          <Button disabled={busy} type="submit">
            {busy ? "Masuk..." : "Masuk"} <ArrowRight size={17} />
          </Button>
        </form>
      </main>
    </div>
  );
}
function Dashboard() {
  const [stats, setStats] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true, busy = false;
    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const data = await api("admin/dashboard");
        if (live) { setStats(data); setError(""); }
      } catch (e) {
        if (live) setError(errorText(e));
      } finally { busy = false; }
    }
    void load();
    const timer = setInterval(load,60000);
    document.addEventListener("visibilitychange",load);
    return () => {
      live=false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange",load);
    };
  }, []);
  const active = stats?.current_session;
  const metrics = [
    ["submissions","Tulisan",FileText],
    ["writers","Penulis",Users],
    ["submitted","Perlu ditinjau",Clock],
    ["starred","Berbintang",Star],
  ] as const;
  return <div className="desk">
    <div className="desk-heading">
      <h1>Dashboard</h1>
      <Link href="/admin/sessions/new" className="btn primary"><Plus size={17}/>Buat sesi</Link>
    </div>
    <ErrorBox message={error}/>
    <dl className="desk-totals">
      {metrics.map(([key,label,Icon])=><div key={key}>
        <dt><Icon size={17}/>{label}</dt><dd>{stats?.[key] ?? "—"}</dd>
      </div>)}
    </dl>
    {!stats ? (!error && <Spinner/>) : <div className="desk-columns">
      <section className="desk-feed">
        <h2>Tulisan terbaru</h2>
        {!stats.recent?.length && <Empty title="Belum ada tulisan"/>}
        {stats.recent?.map((row:{id:string;title:string;status:string;name:string;theme_title:string;is_starred:boolean})=>
          <Link key={row.id} href={"/admin/submissions/"+row.id} className="desk-entry">
            <span className="initials" aria-hidden="true">{row.name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase()}</span>
            <div><strong>{row.title}{row.is_starred && <Star size={13} aria-label="Berbintang" fill="currentColor"/>}</strong>
              <small>{row.name} · {row.theme_title}</small></div>
            <span className="entry-state" data-state={row.status}>{statusLabel[row.status]}</span>
            <ChevronRight size={15}/>
          </Link>)}
      </section>
      <aside className="desk-side">
        <section className="desk-session">
          <svg viewBox="0 0 140 100" aria-hidden="true">
            <circle cx="89" cy="28" r="36" fill="var(--sun)"/>
            {[0,1,2,3,4,5].map(i=><ellipse key={i} cx="89" cy="28" rx="78" ry="23" transform={"rotate("+(-32+i*9)+" 89 28)"} stroke="currentColor" strokeWidth=".9" fill="none"/>)}
          </svg>
          {active ? <>
            <span className="live">Sesi aktif</span>
            <h2>{active.title}</h2>
            <div className="desk-meta">{active.theme_count} tema · Maks. {active.max_pages} halaman</div>
            <div className="desk-meta"><CalendarDays size={15}/>{date(active.end_at)}</div>
            <Link href={"/admin/sessions/"+active.id+"/submissions"}>Lihat tulisan <ArrowRight size={16}/></Link>
          </> : <><h2>Belum ada sesi aktif</h2><Link href="/admin/sessions">Kelola sesi <ArrowRight size={16}/></Link></>}
        </section>
        <details className="desk-summary">
          <summary>Statistik lainnya</summary>
          <p>{stats.sessions} sesi · {stats.active} aktif</p>
          <p>{stats.drafts} draft · {stats.reviewed} diperiksa AI</p>
        </details>
      </aside>
    </div>}
  </div>;
}
const blankTheme = (): Theme => ({
  title: "",
  description: "",
  instructions: "",
  available: true,
});
const localDate = (value: string) =>
  new Date(new Date(value).getTime() + 7 * 3600000).toISOString().slice(0, 16);
function Sessions({ autoCreate = false }: { autoCreate?: boolean }) {
  const router = useRouter();
  function closeEditor(){
    setEditing(null);
    setError("");
    if(autoCreate) router.replace("/admin/sessions");
    window.scrollTo(0,0);
  }
  const [sessions, setSessions] = useState<any[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [editing, setEditing] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [remove, setRemove] = useState<any>(null);
  const load = () =>
    api("admin/sessions")
      .then(setSessions)
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false));
  useEffect(() => {
    if(autoCreate) return;
    void load();
    const timer = setInterval(() => {if(!document.hidden) void load()}, 60000);
    return () => clearInterval(timer);
  }, [autoCreate]);
  useEffect(() => {
    if (autoCreate) create();
    else setEditing(null);
  }, [autoCreate]);
  function create() {
    setError("");
    setEditing({
      title: "",
      description: "",
      start_at: localDate(new Date().toISOString()),
      end_at: localDate(new Date(Date.now() + 5 * 86400000).toISOString()),
      max_pages: 8,
      status: "scheduled",
      themes: [blankTheme()],
    });
  }
  if(editing) return <div className="session-builder">
    <button className="return-link" onClick={closeEditor}><ArrowLeft size={16}/>Kelola sesi</button>
    <div className="desk-heading"><h1>{editing.id ? "Edit sesi" : "Buat sesi"}</h1></div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              try {
                const body = {
                  ...editing,
                  start_at: wibDateToISO(editing.start_at),
                  end_at: wibDateToISO(editing.end_at),
                };
                await api(
                  "admin/sessions" + (editing.id ? "/" + editing.id : ""),
                  editing.id ? "PUT" : "POST",
                  body,
                );
                closeEditor();
                if (!autoCreate) await load();
              } catch (e) {
                setError(errorText(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="session-fields">
            <section>
            <h2>Detail sesi</h2>
            <label>
              Nama sesi
              <input
                required
                placeholder="Nama sesi penulisan" value={editing.title}
                maxLength={150}
                onChange={(e) =>
                  setEditing({ ...editing, title: e.target.value })
                }
              />
            </label>
            <label>
              Deskripsi
              <textarea
                placeholder="Gambaran singkat sesi" value={editing.description}
                onChange={(e) =>
                  setEditing({ ...editing, description: e.target.value })
                }
              />
            </label>
            <div className="form-grid">
              <label>
                Mulai (WIB)
                <input
                  type="datetime-local"
                  required
                  value={editing.start_at}
                  onChange={(e) =>
                    setEditing({ ...editing, start_at: e.target.value })
                  }
                />
              </label>
              <label>
                Berakhir (WIB)
                <input
                  type="datetime-local"
                  required
                  value={editing.end_at}
                  onChange={(e) =>
                    setEditing({ ...editing, end_at: e.target.value })
                  }
                />
              </label>
            </div>
            <div className="form-grid">
              <label>
                Maksimal halaman
                <input
                  type="number"
                  min="1"
                  max="30"
                  required
                  value={editing.max_pages}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      max_pages: Number(e.target.value),
                    })
                  }
                />
              </label>
              <label>
                Status
                <select
                  value={editing.status}
                  onChange={(e) =>
                    setEditing({ ...editing, status: e.target.value })
                  }
                >
                  <option value="scheduled">Terjadwal</option>
                  <option value="open">Terbuka sesuai jadwal</option>
                  <option value="closed">Ditutup manual</option>
                </select>
              </label>
            </div>
            </section>
            <section><h2>Tema penulisan</h2>
            {editing.themes.map((t: Theme, i: number) => (
              <fieldset className="theme-form" key={i}>
                <legend>Tema {i + 1}</legend>
                <label>
                  Judul
                  <input
                    required
                    placeholder="Judul tema" value={t.title}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        themes: editing.themes.map((x: Theme, j: number) =>
                          j === i ? { ...x, title: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Deskripsi
                  <textarea
                    placeholder="Apa yang perlu dibahas?" value={t.description}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        themes: editing.themes.map((x: Theme, j: number) =>
                          j === i ? { ...x, description: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Petunjuk penulisan
                  <textarea
                    placeholder="Arahan untuk penulis" value={t.instructions}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        themes: editing.themes.map((x: Theme, j: number) =>
                          j === i ? { ...x, instructions: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <div className="form-bottom">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={t.available}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          themes: editing.themes.map((x: Theme, j: number) =>
                            j === i ? { ...x, available: e.target.checked } : x,
                          ),
                        })
                      }
                    />{" "}
                    Tersedia untuk penulis
                  </label>
                  {editing.themes.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() =>
                        setEditing({
                          ...editing,
                          themes: editing.themes.filter(
                            (_: Theme, j: number) => j !== i,
                          ),
                        })
                      }
                    >
                      Hapus tema
                    </Button>
                  )}
                </div>
              </fieldset>
            ))}
            {
              <Button
                variant="secondary"
                type="button"
                onClick={() =>
                  setEditing({
                    ...editing,
                    themes: [...editing.themes, blankTheme()],
                  })
                }
              >
                <Plus size={14} /> Tambah tema
              </Button>
            }
            </section></div>
            <ErrorBox message={error} />
            <div className="session-save">
              <Button
                type="button"
                variant="ghost"
                onClick={closeEditor}
              >
                Batal
              </Button>
              <Button disabled={busy}>
                {busy ? "Menyimpan..." : "Simpan sesi"}
              </Button>
            </div>
          </form>
  </div>;
  if(autoCreate) return <Spinner/>;
  return (
    <>
      <div className="desk-heading">
        <div>
          <h1>Kelola sesi</h1>
        </div>
        <Link className="btn primary" href="/admin/sessions/new"><Plus size={16}/>Buat sesi</Link>
      </div>
      <ErrorBox message={error} />
      {loading ? (
        <Spinner />
      ) : !sessions.length ? (
        <Empty title="Belum Ada Sesi Penulisan" />
      ) : (
        <div className="session-shelf">
          {sessions.map((s) => {
            const state = sessionOpen(s)
              ? "open"
              : s.status === "closed" || new Date(s.end_at) < new Date()
                ? "closed"
                : "scheduled";
            return (
              <article className="session-tile" data-state={state} key={s.id}>
                <div className="tile-heading">
                  <span className="entry-state" data-state={state}>{statusLabel[state]}</span>
                  <div>
                    <button
                      className="icon-button"
                      aria-label={"Edit " + s.title}
                      onClick={() => {
                        setError("");
                        window.scrollTo(0,0);
                        setEditing({
                          ...s,
                          start_at: localDate(s.start_at),
                          end_at: localDate(s.end_at),
                        });
                      }}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label={"Hapus " + s.title}
                      onClick={() => setRemove(s)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <h2>{s.title}</h2>
                {s.description && <p>{s.description}</p>}
                <dl className="session-dates">
                  <div>
                    <dt>Mulai</dt>
                    <dd>{date(s.start_at)}</dd>
                  </div>
                  <div>
                    <dt>Berakhir</dt>
                    <dd>{date(s.end_at)}</dd>
                  </div>
                </dl>
                <div className="session-themes">
                  {s.themes.map((t: Theme) => (
                    <span key={t.id}>{t.title}</span>
                  ))}
                </div>
                <div className="tile-bottom">
                  <span>
                    {s.count} tulisan · Maks. {s.max_pages} halaman
                  </span>
                  <Link
                    className="btn ghost"
                    href={`/admin/sessions/${s.id}/submissions`}
                  >
                    Lihat tulisan <ArrowRight size={15}/>
                  </Link>
                  <Button
                    variant="ghost"
                    onClick={async () => {
                      try {
                        await api("admin/sessions/" + s.id, "PATCH", {
                          status: s.status !== "closed" && state !== "closed" ? "closed" : "open",
                        });
                        await load();
                      } catch (e) {
                        setError(errorText(e));
                      }
                    }}
                  >
                    {s.status !== "closed" && state !== "closed" ? "Tutup sesi" : "Buka sesi"}{" "}

                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <Modal
        open={!!remove}
        onOpenChange={() => setRemove(null)}
        title={Number(remove?.count) > 0 ? "Tutup sesi ini?" : "Hapus sesi ini?"}
        description={Number(remove?.count) > 0 ? "Sesi akan ditutup. Tulisan peserta tetap tersimpan." : "Sesi kosong akan dihapus."}
      >
        <ErrorBox message={error} />
        <div className="form-bottom">
          <Button variant="secondary" onClick={() => setRemove(null)}>
            Batal
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              try {
                await api("admin/sessions/" + remove.id, "DELETE");
                setRemove(null);
                await load();
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            {Number(remove?.count) > 0 ? "Tutup sesi" : "Hapus sesi"}
          </Button>
        </div>
      </Modal>
    </>
  );
}
function SubmissionList({
  starred,
  ai,
  fixedSession,
}: {
  starred: boolean;
  ai: boolean;
  fixedSession?: string;
}) {
  const [items, setItems] = useState<any[]>([]),
    [sessions, setSessions] = useState<SessionData[]>([]),
    [total, setTotal] = useState(0),
    [page, setPage] = useState(1),
    [q, setQ] = useState(""),
    [session, setSession] = useState(fixedSession || ""),
    [status, setStatus] = useState(""),
    [theme, setTheme] = useState(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [remove, setRemove] = useState<any>(null),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    api("admin/sessions")
      .then(setSessions)
      .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      const query = new URLSearchParams({
        q,
        session,
        status,
        theme,
        page: String(page),
        star: starred ? "1" : "0",
        ai: ai ? "1" : "0",
      });
      api("admin/submissions?" + query)
        .then((d) => {
          if (active) {
            setItems(d.items);
            setTotal(d.total);
          }
        })
        .catch((e) => setError(errorText(e)))
        .finally(() => {
          if (active) setLoading(false);
        });
    }, q ? 200 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, session, status, theme, page, starred, ai, refresh]);
  useEffect(() => { const timer = setInterval(() => setRefresh((value) => value + 1), 60000); return () => clearInterval(timer); }, []);
  const themes = [
    ...new Set(
      sessions
        .filter((s) => !session || s.id === session)
        .flatMap((s) => s.themes.map((t) => t.title)),
    ),
  ];
  return (
    <>
      {fixedSession && <Link className="return-link" href="/admin/sessions"><ArrowLeft size={16}/>Kelola sesi</Link>}
      <div className="desk-heading manuscripts-title">
        <div>
          <h1>
            {starred
              ? "Tulisan berbintang"
              : ai
                ? "Pemeriksaan AI"
                : sessions.find((s) => s.id === fixedSession)?.title ||
                  "Tulisan sesi"}
          </h1>
        </div>
        <span className="count-pill">{total} tulisan</span>
      </div>
      <ErrorBox message={error} />
      <div className="manuscript-filters">
        <label className="search-input">
          <Search size={17} />
          <input
            aria-label="Cari nama atau NIM" placeholder="Cari nama atau NIM"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </label>
        {!fixedSession && (
          <select
            aria-label="Filter sesi"
            value={session}
            onChange={(e) => {
              setSession(e.target.value);
              setTheme("");
              setPage(1);
            }}
          >
            <option value="">Semua sesi</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="Filter tema"
          value={theme}
          onChange={(e) => {
            setTheme(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Semua tema</option>
          {themes.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select
          aria-label="Filter status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Semua status</option>
          {["draft", "submitted", "revision", "reviewed"].map((s) => (
            <option key={s} value={s}>
              {statusLabel[s]}
            </option>
          ))}
        </select>
      </div>
      {loading ? (
        <Spinner />
      ) : !items.length ? (
        <Empty title="Belum ada tulisan">
          Tulisan yang sesuai filter akan tampil di sini.
        </Empty>
      ) : (
        <div className="manuscripts">
          {items.map(r=><article key={r.id} className="manuscript">
            <span className="initials" aria-hidden="true">{r.name.trim().split(/\s+/).slice(0,2).map((part:string)=>part[0]).join("").toUpperCase()}</span>
            <Link className="manuscript-link" href={"/admin/submissions/"+r.id}>
              <strong>{r.title}</strong>
              <small>{r.name} · {r.theme_title}</small>
            </Link>
            <span className="entry-state" data-state={r.status}>{statusLabel[r.status]}</span>
            <div className="manuscript-tools">                      <button
                        className="icon-button"
                        aria-label={
                          r.is_starred ? "Hapus bintang" : "Bintangi tulisan"
                        }
                        onClick={async () => {
                          try {
                            await api("admin/submissions/" + r.id, "PATCH", {
                              is_starred: !r.is_starred,
                            });
                            setRefresh((v) => v + 1);
                          } catch (e) {
                            setError(errorText(e));
                          }
                        }}
                      >
                        <Star
                          size={17}
                          fill={r.is_starred ? "currentColor" : "none"}
                          className={r.is_starred ? "gold" : ""}
                        />
                      </button>

                      <button
                        className="icon-button"
                        aria-label="Hapus tulisan"
                        onClick={() => setRemove(r)}
                      >
                        <Trash2 size={16} />
                      </button>
</div>
            <details open={ai || undefined}>
              <summary>{r.pages} halaman · {date(r.updated_at)}</summary>
              <div>{r.nim} · {r.membership_status} {r.department} · {r.session_title}</div>
              <div>Pemeriksaan AI · {r.ai_status || "Belum dicek"} {r.ai_status && <span>({r.ai_checked_pages}/{r.pages} halaman)</span>}</div>
              {r.ai_status && (r.ai_version !== r.content_version || r.ai_checked_pages !== r.pages) && <small className="field-error">Periksa status tiap halaman</small>}
            </details>
          </article>)}
        </div>
      )}
      <div className="pagination">
        <span>
          {total} tulisan · Halaman {page} dari{" "}
          {Math.max(1, Math.ceil(total / 15))}
        </span>
        <div>
          <Button
            variant="secondary"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
          >
            <ChevronLeft size={15} />
          </Button>
          <Button
            variant="secondary"
            disabled={page * 15 >= total}
            onClick={() => setPage((p) => p + 1)}
          >
            <ChevronRight size={15} />
          </Button>
        </div>
      </div>
      <Modal
        open={!!remove}
        onOpenChange={() => setRemove(null)}
        title="Hapus tulisan secara permanen?"
        description={
          "Tulisan “" +
          (remove?.title || "") +
          "”, halaman, catatan, dan ulasannya akan dihapus."
        }
      >
        <ErrorBox message={error} />
        <div className="form-bottom">
          <Button variant="secondary" onClick={() => setRemove(null)}>
            Batal
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              try {
                await api("admin/submissions/" + remove.id, "DELETE");
                setRemove(null);
                setRefresh((v) => v + 1);
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            Hapus tulisan
          </Button>
        </div>
      </Modal>
    </>
  );
}
function AdminSettings() {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [min, setMin] = useState(5),
    [max, setMax] = useState(20),
    [cooldownHours, setCooldownHours] = useState(0),
    [testingGemini, setTestingGemini] = useState(false),
    [geminiResult, setGeminiResult] = useState("");
  const form = useForm<{ currentPassword: string; newPassword: string }>();
  useEffect(() => {
    api("admin/settings")
      .then((d) => {
        setData(d);
        setCooldownHours(
          Number(
            d.settings.find((s: any) => s.key === "writer_cooldown_hours")
              ?.value ?? 0,
          ),
        );
        const pattern = d.settings.find(
          (s: any) => s.key === "nim_pattern",
        )?.value;
        const m = pattern?.match(/\{(\d+),(\d+)\}/);
        if (m) {
          setMin(Number(m[1]));
          setMax(Number(m[2]));
        }
      })
      .catch((e) => setError(errorText(e)));
  }, []);
  return (
    <>
      <div className="admin-page-heading">
        <div>
          <h1>Pengaturan</h1>
        </div>
      </div>
      <ErrorBox message={error} />
      {message && <div className="success-banner">{message}</div>}
      <div className="settings-grid">
        <section className="settings-card">
          <h3>
            <LockKeyhole size={19} /> Keamanan akun
          </h3>
          <form
            onSubmit={form.handleSubmit(async (v) => {
              try {
                await api("admin/settings", "PUT", v);
                setMessage(
                  "Kata sandi diperbarui. Sesi admin lain telah dikeluarkan.",
                );
                form.reset();
              } catch (e) {
                setError(errorText(e));
              }
            })}
          >
            <label>
              Kata sandi saat ini
              <PasswordInput
                type="password"
                autoComplete="current-password"
                required
                {...form.register("currentPassword")}
              />
            </label>
            <label>
              Kata sandi baru
              <PasswordInput
                type="password"
                minLength={12}
                autoComplete="new-password"
                required
                {...form.register("newPassword")}
              />
              <small>Minimal 12 karakter.</small>
            </label>
            <Button disabled={form.formState.isSubmitting}>
              Perbarui kata sandi
            </Button>
          </form>
        </section>
        <section className="settings-card">
          <h3>
            <Settings size={19} /> Aturan NIM
          </h3>
          <p>NIM disimpan sebagai teks, termasuk angka nol di awal.</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api("admin/settings", "PATCH", { min, max });
                setMessage("Aturan NIM diperbarui.");
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            <div className="form-grid">
              <label>
                Minimal digit
                <input
                  type="number"
                  min="5"
                  max="20"
                  value={min}
                  onChange={(e) => setMin(Number(e.target.value))}
                />
              </label>
              <label>
                Maksimal digit
                <input
                  type="number"
                  min={min}
                  max="20"
                  value={max}
                  onChange={(e) => setMax(Number(e.target.value))}
                />
              </label>
            </div>
            <Button>Simpan aturan</Button>
          </form>
        </section>
        <section className="settings-card">
          <h3>Jeda pengiriman</h3>
          <p>
            Penulis menunggu setelah mengirim sebelum bisa menulis lagi. Tulisan
            terkirim tetap hanya dapat dibaca.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api("admin/settings", "PATCH", {
                  cooldown_hours: cooldownHours,
                });
                setMessage("Jeda pengiriman diperbarui.");
                setError("");
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            <label>
              Lama jeda (jam)
              <input
                type="number"
                min="0"
                max="8760"
                required
                value={cooldownHours}
                onChange={(e) => setCooldownHours(Number(e.target.value))}
              />
              <small>Isi 0 agar penulis bisa langsung memilih tema lain. Satu artikel per tema per browser.</small>
            </label>
            <Button>Simpan jeda</Button>
          </form>
        </section>
        <section className="settings-card">
          <h3>
            <Activity size={19} /> Konfigurasi integrasi
          </h3>
          <p>
            Status menunjukkan environment variable tersedia; bukan hasil uji
            koneksi.
          </p>
          {Object.entries(data?.integrations || {}).map(([k, v]) => (
            <div className="integration-row" key={k}>
              <strong>
                {
                  {
                    database: "Neon PostgreSQL",
                    gemini: "Google Gemini",
                    images: "Cloudinary",
                  }[k]
                }
              </strong>
              <span className={"badge " + (v ? "open" : "closed")}>
                {v ? "Dikonfigurasi" : "Belum diisi"}
              </span>
            </div>
          ))}
        </section>
        <section className="settings-card">
          <h3>Uji koneksi Gemini</h3>
          <p>
            Memeriksa API key dan ketersediaan model tanpa mengirim tulisan.
          </p>
          <Button
            disabled={testingGemini}
            onClick={async () => {
              setTestingGemini(true);
              setGeminiResult("");
              try {
                const r = await api("admin/settings/gemini-check", "POST", {});
                setGeminiResult(r.message);
              } catch (e) {
                setGeminiResult(errorText(e));
              } finally {
                setTestingGemini(false);
              }
            }}
          >
            {testingGemini ? "Memeriksa..." : "Uji koneksi Gemini"}
          </Button>
          {geminiResult && (
            <p className="gemini-test-result" role="status">
              {geminiResult}
            </p>
          )}
        </section>
        <section className="settings-card">
          <h3>
            <ShieldCheck size={19} /> Aktivitas admin
          </h3>
          <div className="audit-list">
            {data?.audit.map((a: any, i: number) => (
              <div key={i}>
                <span>{a.action}</span>
                <small>{date(a.created_at)}</small>
              </div>
            ))}
            {!data?.audit.length && <p>Belum ada aktivitas.</p>}
          </div>
        </section>
      </div>
    </>
  );
}
