"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, errorText, ErrorBox, Spinner } from "./ui";
const labels: Record<string, string> = {
  visible: "Terbit",
  pending: "Belum terbit",
  hidden: "Disembunyikan",
  rejected: "Ditolak AI",
};
export function ArticleAdmin() {
  const [feed, setFeed] = useState<any>(),
    [filter, setFilter] = useState(""),
    [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [refresh, setRefresh] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState("");
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setError("");
      api(
        "admin/articles?status=" +
          filter +
          "&q=" +
          encodeURIComponent(q) +
          "&page=" +
          page,
      )
        .then((d) => {
          if (active) setFeed(d);
        })
        .catch((e) => {
          if (active) setError(errorText(e));
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [filter, q, page, refresh]);
  async function change(row: any) {
    const check = row.state === "pending" || row.state === "rejected";
    if (
      check &&
      !confirm(
        "Periksa dengan AI dan terbitkan artikel beserta nama penulis jika lolos? Pastikan penulis setuju.",
      )
    )
      return;
    setBusy(row.id);
    setError("");
    try {
      await api(
        "admin/articles/" + row.id + (check ? "/publish" : ""),
        check ? "POST" : "PATCH",
        check ? {} : { visible: row.state !== "visible" },
      );
      setRefresh((r) => r + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="press-desk">
      <h2>Publikasi artikel</h2>
      <div className="manuscript-filters">
        <input
          type="search"
          aria-label="Cari artikel"
          placeholder="Judul, tema, atau penulis"
          value={q}
          onChange={(e) => {
            setPage(1);
            setQ(e.target.value);
          }}
        />
        <select
          aria-label="Status publikasi"
          value={filter}
          onChange={(e) => {
            setPage(1);
            setFilter(e.target.value);
          }}
        >
          <option value="">Semua status</option>
          {Object.entries(labels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <ErrorBox message={error} />
      {!feed ? (
        !error && <Spinner />
      ) : !feed.items.length ? (
        <p>Belum ada artikel yang sesuai.</p>
      ) : (
        feed.items.map((r: any) => (
          <div className="press-row" key={r.id}>
            <div>
              <Link href={"/admin/submissions/" + r.id}>
                <strong>{r.title}</strong>
              </Link>
              <small>
                {r.name} · {r.theme}
              </small>
              {r.state === "rejected" && <small>{r.reason}</small>}
            </div>
            <span>
              {labels[r.state]} · ★ {r.rating || "–"} ({r.votes})
            </span>
            <div>
              {r.state === "visible" && (
                <Link href={"/artikel/" + r.id}>Baca</Link>
              )}
              {r.eligible && (
                <button disabled={!!busy} onClick={() => change(r)}>
                  {busy === r.id
                    ? "Memproses…"
                    : r.state === "visible"
                      ? "Sembunyikan"
                      : r.state === "hidden"
                        ? "Tampilkan"
                        : "Periksa & terbitkan"}
                </button>
              )}
            </div>
          </div>
        ))
      )}
      {(page > 1 || feed?.total > 20) && (
        <div className="journal-pages">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>
            Sebelumnya
          </button>
          {page}
          <button
            disabled={page * 20 >= feed?.total}
            onClick={() => setPage(page + 1)}
          >
            Berikutnya
          </button>
        </div>
      )}
    </section>
  );
}
