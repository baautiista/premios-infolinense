import { useCallback, useEffect, useRef, useState } from "react";
import type { SiteInfo, Winner, WinnerData, WinnersData } from "../../shared/types";
import { formatMadrid } from "../../shared/time";
import { BrandCurve, CURVE_PATH, CategoryTag, Logo, Portrait, Section, initials } from "../components/brand";
import { Link } from "../nav";
import { ShareButton } from "./nominees";

function NotYet({ site }: { site: SiteInfo }) {
  return (
    <Section className="pt-10">
      <div className="mx-auto max-w-2xl rounded-[2rem] bg-night/50 p-8 text-center ring-1 ring-white/15 sm:p-12">
        <h1 className="display text-[clamp(2rem,7vw,3.2rem)]">Los ganadores aún no se han publicado</h1>
        <p className="mt-5 text-lg text-white/90">
          {site.phase.results_at ? <>Se darán a conocer el {formatMadrid(site.phase.results_at)}.</> : <>Se darán a conocer cuando termine la votación.</>}
        </p>
        <p className="mt-6">
          <Link href="/categorias" className="btn btn-primary">
            Ver las candidaturas
          </Link>
        </p>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Cuenta atrás hasta la publicación                                   */
/* ------------------------------------------------------------------ */

function useNow(active = true) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

function BigCountdown({ target, onDone }: { target: string; onDone: () => void }) {
  const now = useNow();
  const end = Date.parse(target);
  const diff = now === null ? null : Math.max(0, end - now);
  const done = diff === 0;
  useEffect(() => {
    if (done) onDone();
  }, [done, onDone]);
  const parts =
    diff === null
      ? null
      : [
          { v: Math.floor(diff / 86_400_000), l: "días" },
          { v: Math.floor((diff / 3_600_000) % 24), l: "horas" },
          { v: Math.floor((diff / 60_000) % 60), l: "minutos" },
          { v: Math.floor((diff / 1000) % 60), l: "segundos" },
        ].filter((p, i) => i > 0 || p.v > 0);
  return (
    <div className="flex justify-center gap-2 sm:gap-4" role="timer" aria-live="off">
      {(parts ?? [0, 1, 2].map(() => ({ v: null as number | null, l: "" }))).map((p, i) => (
        <div key={i} className="min-w-[4.6rem] rounded-3xl bg-night/55 px-3 py-4 text-center ring-1 ring-white/20 sm:min-w-28 sm:px-5 sm:py-6">
          <span className="display block text-[clamp(2.4rem,11vw,4.6rem)] leading-none tabular-nums">{p.v === null ? "··" : String(p.v).padStart(2, "0")}</span>
          <span className="mt-2 block text-[0.72rem] font-semibold tracking-wide text-mist uppercase">{p.l || " "}</span>
        </div>
      ))}
    </div>
  );
}

function CountdownStage({ target, onPublished, demo }: { target: string; onPublished: (d: WinnersData) => void; demo?: WinnersData }) {
  const [waiting, setWaiting] = useState(false);
  const startPolling = useCallback(() => setWaiting(true), []);

  useEffect(() => {
    if (!waiting) return;
    if (demo) {
      const t = setTimeout(() => onPublished(demo), 1500);
      return () => clearTimeout(t);
    }
    let stop = false;
    let tries = 0;
    const tick = async () => {
      if (stop) return;
      tries++;
      try {
        const r = await fetch("/api/page?path=%2Fganadores", { headers: { Accept: "application/json" }, cache: "no-store" });
        const j = (await r.json()) as { data?: WinnersData };
        if (j.data?.published && j.data.awards.length) {
          onPublished(j.data);
          return;
        }
      } catch {
        /* reintenta */
      }
      setTimeout(tick, Math.min(15000, 2500 + tries * 500));
    };
    const t = setTimeout(tick, 1200);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [waiting, onPublished, demo]);

  return (
    <div className="relative min-h-[82svh] overflow-hidden">
      <BrandCurve draw className="absolute -left-40 top-0 h-[75rem] w-[75rem] max-w-none" />
      <Section className="relative flex min-h-[80svh] flex-col items-center justify-center py-10 text-center">
        <div className="w-[min(70vw,24rem)]">
          <Logo animate priority />
        </div>
        <p className="kicker anim-rise anim-delay-1 mt-10 text-lime">Votaciones cerradas</p>
        <h1 className="display anim-rise anim-delay-1 mt-3 text-[clamp(2.2rem,8vw,4.2rem)]">
          {waiting ? "¡Ha llegado el momento!" : "Los ganadores, en muy poco"}
        </h1>
        <div className="anim-rise anim-delay-2 mt-9">
          {waiting ? (
            <p className="flex items-center gap-3 text-xl font-semibold text-white/90">
              <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-lime" aria-hidden="true" />
              Preparando los resultados…
            </p>
          ) : (
            <BigCountdown target={target} onDone={startPolling} />
          )}
        </div>
        <p className="anim-rise anim-delay-3 mt-8 max-w-[38ch] text-lg text-white/85">
          {waiting ? "En unos segundos podrás descubrir a los ganadores." : <>Publicación de los ganadores: {formatMadrid(target)}. No hace falta recargar la página.</>}
        </p>
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Demostración: /ganadores?demo=1 (datos inventados, no son resultados) */
/* ------------------------------------------------------------------ */

/** Con sesión de administración: vista previa con las candidaturas reales y un ganador al azar. */
async function isAdmin(): Promise<boolean> {
  try {
    const r = await fetch("/api/admin/me", { headers: { "X-Premios-Admin": "1" }, credentials: "same-origin" });
    return r.ok;
  } catch {
    return false;
  }
}

async function buildDemo(): Promise<{ data: WinnersData; real: boolean }> {
  const get = async <T,>(path: string) =>
    ((await (await fetch(`/api/page?path=${encodeURIComponent(path)}`, { headers: { Accept: "application/json" } })).json()) as { data: T }).data;
  const cats = (await get<{ categories: Winner["category"][] }>("/categorias")).categories.filter((c) => c.votable);
  if (await isAdmin()) {
    const lists = await Promise.all(cats.map((c) => get<{ nominees: Winner["nominees"] }>(`/categorias/${c.slug}`).catch(() => ({ nominees: [] }))));
    const awards: Winner[] = [];
    cats.forEach((c, i) => {
      const nominees = lists[i].nominees ?? [];
      if (!nominees.length) return;
      const votes = Object.fromEntries(nominees.map((n) => [n.id, Math.floor(Math.random() * 400) + 20]));
      const sorted = [...nominees].sort((a, b) => votes[b.id] - votes[a.id]);
      awards.push({ category: c, nominees: sorted, winner: sorted[0], reason: null, votes, total: Object.values(votes).reduce((x, y) => x + y, 0) });
    });
    return { data: { awards, published: true }, real: true };
  }
  const letters = ["A", "B", "C", "D", "E"];
  let id = 900000;
  const awards = cats.slice(0, 4).map((c) => {
    const nominees = letters.slice(0, Math.max(3, Math.min(5, c.nominee_count || 4))).map((l) => ({
      id: ++id,
      slug: "",
      name: `Candidatura ${l}`,
      subtitle: "Ejemplo para la demostración",
      reason: null,
      bio: null,
      merits: [],
      links: [],
      photo_portrait: null,
      photo_square: null,
      photo_wide: null,
      photo_alt: null,
      photo_credit: null,
      category_id: c.id,
    }));
    const votes = Object.fromEntries(nominees.map((n, i) => [n.id, 300 - i * 55]));
    return { category: c, nominees, winner: nominees[0], reason: null, votes, total: Object.values(votes).reduce((x, y) => x + y, 0) };
  });
  return { data: { awards, published: true }, real: false };
}

function DemoBanner({ real }: { real: boolean }) {
  return (
    <p className="sticky top-0 z-50 bg-lime px-4 py-2 text-center text-sm font-bold text-navy">
      {real ? "VISTA PREVIA PARA LA ORGANIZACIÓN · Ganadores elegidos AL AZAR: no son los resultados" : "DEMOSTRACIÓN · Nombres inventados: no son los resultados reales"}
    </p>
  );
}

const fmt = (n: number) => n.toLocaleString("es-ES");
const votesLabel = (n: number) => `${fmt(n)} ${n === 1 ? "voto" : "votos"}`;
const pct = (n: number, total: number) => (total ? `${(Math.round((n / total) * 1000) / 10).toLocaleString("es-ES")} %` : "");

/* ------------------------------------------------------------------ */
/* Carta 3D                                                            */
/* ------------------------------------------------------------------ */

function PlayingCard({ award, flipped, onFlip, label }: { award: Winner; flipped: boolean; onFlip: () => void; label: string }) {
  const c = award.category;
  const w = award.winner!;
  return (
    <div className="deck">
      <div className="deal-in">
        <button
          type="button"
          onClick={onFlip}
          disabled={flipped}
          aria-label={flipped ? `${c.name}: ${w.name}` : `Dar la vuelta a la carta de ${c.name}`}
          className={`card3d ${flipped ? "is-flipped" : ""}`}
        >
          {/* Cara: ganador */}
          <span className="card-face card-front" style={{ background: c.color, color: c.ink }}>
            {award.coWinner ? (
              <span className="grid grid-cols-2 gap-1.5 p-2.5 pb-0">
                <Portrait nominee={w} color={c.color} priority className="rounded-[0.9rem]" />
                <Portrait nominee={award.coWinner} color={c.color} priority className="rounded-[0.9rem]" />
              </span>
            ) : (
              <span className="block p-2.5 pb-0">
                <Portrait nominee={w} color={c.color} priority className="rounded-[1.1rem]" />
              </span>
            )}
            <span className="block px-4 pt-3 pb-4 text-left">
              <span className="block text-[0.68rem] font-bold tracking-[0.14em] uppercase opacity-80">{award.coWinner ? "Premio compartido · ex aequo" : label}</span>
              <span className={`display mt-1 block leading-[1.02] ${award.coWinner ? "text-[clamp(1.05rem,4.6vw,1.4rem)]" : "text-[clamp(1.35rem,6vw,1.9rem)]"}`}>
                {award.coWinner ? `${w.name} y ${award.coWinner.name}` : w.name}
              </span>
              {w.subtitle && !award.coWinner && <span className="mt-1 block truncate text-sm font-semibold opacity-80">{w.subtitle}</span>}
            </span>
            <span className="card-shine" aria-hidden="true" />
          </span>
          {/* Dorso */}
          <span className="card-face card-back" style={{ background: c.color === "#FFFFFF" ? "#080B8F" : c.color }}>
            <span className="card-back-frame" aria-hidden="true" />
            <span className="relative flex h-full flex-col items-center justify-center gap-5 px-6">
              <span className="block w-full max-w-[13rem]">
                <Logo />
              </span>
              <span className="text-xs font-bold tracking-[0.2em] text-white/85 uppercase">{c.name}</span>
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* «Descubre a los ganadores»                                          */
/* ------------------------------------------------------------------ */

/**
 * Presentación digital: cuenta atrás → «Conocer a los ganadores» → una carta por premio,
 * que se reparte boca abajo y se gira en 3D. En cada premio, enhorabuena al resto de candidaturas.
 * Teclado: → siguiente, ← anterior, Intro gira la carta. Respeta «reducir movimiento».
 */
export function WinnersPage({ data, site }: { data: WinnersData; site: SiteInfo }) {
  const [live, setLive] = useState<WinnersData>(data);
  const [demo, setDemo] = useState<{ data: WinnersData; target: string; real: boolean } | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(location.search).get("demo") !== "1") return;
    setDemoLoading(true);
    buildDemo()
      .then((d) => {
        setLive({ awards: [], published: false });
        setDemo({ data: d.data, real: d.real, target: new Date(Date.now() + 15_000).toISOString() });
      })
      .catch(() => {})
      .finally(() => setDemoLoading(false));
  }, []);
  const [index, setIndex] = useState(-1); // -1 = portada
  const [flipped, setFlipped] = useState<Set<number>>(new Set());
  const awards = live.awards;
  const current = index >= 0 ? awards[index] : null;
  const isFlipped = flipped.has(index);

  const flip = useCallback(() => setFlipped((s) => new Set(s).add(index)), [index]);
  const go = useCallback(
    (i: number) => {
      setIndex(Math.max(-1, Math.min(awards.length - 1, i)));
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [awards.length],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowRight") go(index + 1);
      if (e.key === "ArrowLeft") go(index - 1);
      if (e.key === "Enter" && index >= 0 && !isFlipped) flip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, isFlipped, go, flip]);

  const onPublished = useCallback((d: WinnersData) => setLive(d), []);

  if (!live.published || !awards.length) {
    if (demoLoading)
      return (
        <Section className="flex min-h-[70svh] flex-col items-center justify-center text-center">
          <span className="inline-block h-4 w-4 animate-pulse rounded-full bg-lime" aria-hidden="true" />
          <p className="mt-4 text-xl font-semibold">Preparando la demostración…</p>
        </Section>
      );
    if (demo)
      return (
        <>
          <DemoBanner real={demo.real} />
          <CountdownStage target={demo.target} onPublished={onPublished} demo={demo.data} />
        </>
      );
    if (site.phase.phase === "closed" && site.phase.results_at) return <CountdownStage target={site.phase.results_at} onPublished={onPublished} />;
    return <NotYet site={site} />;
  }

  if (!current) {
    return (
      <div className="relative min-h-[82svh] overflow-hidden">
        {demo && <DemoBanner real={demo.real} />}
        <BrandCurve draw className="absolute -left-40 top-0 h-[75rem] w-[75rem] max-w-none" />
        <Section className="relative flex min-h-[78svh] flex-col items-center justify-center py-10 text-center">
          <div className="w-[min(80vw,30rem)]">
            <Logo animate priority />
          </div>
          <h1 className="display anim-rise anim-delay-1 mt-10 text-[clamp(2.4rem,9vw,4.6rem)]">Ya tenemos ganadores</h1>
          <p className="anim-rise anim-delay-2 mt-4 max-w-[34ch] text-xl text-white/90">
            {awards.length} premios elegidos por votación popular. Descúbrelos uno a uno.
          </p>
          <div className="anim-rise anim-delay-3 mt-9 flex flex-col items-center gap-4">
            <button type="button" className="btn btn-lime px-10 py-5 text-lg" onClick={() => go(0)} autoFocus>
              Conocer a los ganadores
            </button>
            {!demo && (
              <Link href="/palmares" className="text-sm font-semibold underline decoration-lime decoration-2 underline-offset-4">
                Ver directamente el palmarés
              </Link>
            )}
          </div>
        </Section>
      </div>
    );
  }

  const c = current.category;
  const others = current.nominees.filter((n) => n.id !== current.winner!.id && n.id !== current.coWinner?.id);
  const winnerNames = current.coWinner ? `${current.winner!.name} y ${current.coWinner.name}` : current.winner!.name;
  const last = index === awards.length - 1;
  return (
    <div className="relative overflow-hidden">
      {demo && <DemoBanner real={demo.real} />}
      <BrandCurve key={`curve-${index}`} draw className="absolute -left-48 top-10 h-[80rem] w-[80rem] max-w-none" opacity={isFlipped ? 0.16 : 0.1} />
      <Section className="relative flex flex-col items-center pt-2 pb-36 text-center">
        <p className="kicker text-mist">
          Premio {index + 1} de {awards.length}
        </p>
        <div className="mt-4" key={`tag-${index}`}>
          <CategoryTag category={c} size="lg" className="anim-rise" />
        </div>
        <h1 className="display anim-rise anim-delay-1 mt-3 text-[clamp(1.9rem,7vw,3.4rem)]" key={`h-${index}`}>
          {c.award_title ?? c.name}
        </h1>

        <div className="mt-7 sm:mt-9" key={`card-${index}`}>
          <PlayingCard award={current} flipped={isFlipped} onFlip={flip} label={c.votable ? "Elección del público" : "Reconocimiento"} />
        </div>

        {!isFlipped ? (
          <button type="button" className="btn btn-lime mt-8 anim-rise anim-delay-3" onClick={flip} key={`b-${index}`}>
            Descubrir al ganador
          </button>
        ) : (
          <div className="mt-8 w-full max-w-3xl" key={`after-${index}`}>
            <p className="kicker reveal-after text-lime">¡Enhorabuena, {winnerNames}!</p>
            {current.votes && (
              <p className="reveal-after mt-3 text-[clamp(1.6rem,6vw,2.4rem)] font-black">
                {votesLabel(current.votes[current.winner!.id] ?? 0)}
                {current.coWinner ? " cada uno" : ""}
                <span className="ml-2 text-lg font-semibold text-white/75">{pct(current.votes[current.winner!.id] ?? 0, current.total ?? 0)}</span>
              </p>
            )}
            {current.reason && <p className="reveal-after mx-auto mt-3 max-w-[48ch] text-lg leading-snug text-white/90">{current.reason}</p>}
            {others.length > 0 && (
              <div className="reveal-after mt-8 rounded-[1.75rem] bg-night/45 p-5 ring-1 ring-white/15 sm:p-7" style={{ animationDelay: "0.35s" }}>
                <p className="text-lg font-bold">Enhorabuena también a todas las candidaturas de {c.name}</p>
                <p className="mt-1 text-sm text-white/75">Su nominación ya es un reconocimiento a lo que aportan a La Línea.</p>
                {current.total ? <p className="mt-1 text-sm font-semibold text-white/75">{votesLabel(current.total)} válidos en esta categoría.</p> : null}
                <ul className="mt-5 flex flex-wrap justify-center gap-2.5">
                  {others.map((n, i) => (
                    <li key={n.id} className="mini-deal" style={{ animationDelay: `${0.55 + i * 0.12}s` }}>
                      <Link href={n.slug ? `/nominados/${n.slug}` : "/ganadores?demo=1"} className="flex items-center gap-2.5 rounded-full bg-white/10 py-1.5 pr-4 pl-1.5 ring-1 ring-white/15 transition hover:bg-white/15">
                        {n.photo_square || n.photo_portrait ? (
                          <img src={n.photo_square ?? n.photo_portrait ?? ""} alt="" className="h-9 w-9 rounded-full object-cover" />
                        ) : (
                          <span className="grid h-9 w-9 place-items-center rounded-full text-xs font-black" style={{ background: c.color, color: c.ink }} aria-hidden="true">
                            {initials(n.name)}
                          </span>
                        )}
                        <span className="text-sm font-bold">{n.name}</span>
                        {current.votes && <span className="text-sm font-semibold text-white/70">· {votesLabel(current.votes[n.id] ?? 0)}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!demo && <p className="reveal-after mt-6" style={{ animationDelay: "0.5s" }}>
              <Link href={`/ganadores/${current.winner!.slug}`} className="text-sm font-semibold underline decoration-lime decoration-2 underline-offset-4">
                Página del premio y distintivo para compartir
              </Link>
            </p>}
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {isFlipped ? `${c.name}: gana ${winnerNames}` : ""}
        </p>
      </Section>

      <nav aria-label="Navegación de premios" className="fixed inset-x-0 bottom-0 z-40 border-t border-white/15 bg-navy/90 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2">
          <button type="button" className="btn btn-ghost px-4" onClick={() => go(index - 1)}>
            ← <span className="hidden sm:inline">Anterior</span>
          </button>
          <ol className="hidden items-center gap-1.5 sm:flex" aria-label="Premios">
            {awards.map((a, i) => (
              <li key={a.category.id}>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-label={`${a.category.name}${i === index ? " (actual)" : ""}`}
                  aria-current={i === index ? "step" : undefined}
                  className="block h-2.5 rounded-full transition-all"
                  style={{ width: i === index ? 28 : 10, background: i === index ? "#c8f031" : flipped.has(i) ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.3)" }}
                />
              </li>
            ))}
          </ol>
          {!last ? (
            <button type="button" className={`btn px-5 ${isFlipped ? "btn-lime" : "btn-primary"}`} onClick={() => go(index + 1)}>
              Siguiente premio →
            </button>
          ) : (
            demo ? (
              <button type="button" className="btn btn-lime px-5" onClick={() => location.reload()}>
                Repetir la demo
              </button>
            ) : (
              <Link href="/palmares" className="btn btn-lime px-5">
                Ver palmarés
              </Link>
            )
          )}
        </div>
      </nav>
    </div>
  );
}

export function PalmaresPage({ data, site }: { data: WinnersData; site: SiteInfo }) {
  if (!data.published || !data.awards.length) return <NotYet site={site} />;
  return (
    <Section className="pt-8">
      <p className="kicker text-mist">I edición · 2026</p>
      <h1 className="display mt-3 text-[clamp(2.6rem,9vw,5rem)]">Palmarés</h1>
      <ol className="mt-12 grid gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
        {data.awards.map((a) => (
          <li key={a.category.id}>
            <Link href={`/ganadores/${a.winner!.slug}`} className="group block">
              <Portrait nominee={a.winner!} color={a.category.color} className="transition group-hover:-translate-y-1" sizes="(min-width: 1024px) 30vw, 90vw" />
              <div className="mt-4">
                <CategoryTag category={a.category} size="sm" />
                <p className="mt-2 text-sm font-semibold text-mist">{a.category.award_title}</p>
                <h2 className="display mt-1 text-[1.9rem] leading-tight group-hover:underline">{a.coWinner ? `${a.winner!.name} y ${a.coWinner.name}` : a.winner!.name}</h2>
                {a.coWinner && <p className="text-sm font-semibold text-mist">Premio compartido · ex aequo</p>}
                {a.votes && <p className="mt-1 text-sm font-semibold text-lime">{votesLabel(a.votes[a.winner!.id] ?? 0)}</p>}
              </div>
            </Link>
          </li>
        ))}
      </ol>
      <p className="mt-14">
        <Link href="/ganadores" className="btn btn-ghost">
          Ver la presentación
        </Link>
      </p>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Distintivo digital descargable (1080×1350, formato Instagram)      */
/* ------------------------------------------------------------------ */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

async function drawBadge(canvas: HTMLCanvasElement, award: Winner) {
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  await document.fonts?.ready;
  const c = award.category;
  const w = award.winner!;
  // Fondo oficial
  const g = ctx.createLinearGradient(W, 0, 0, H);
  g.addColorStop(0, "#154DD5");
  g.addColorStop(0.4, "#1038AC");
  g.addColorStop(0.75, "#0C2A89");
  g.addColorStop(1, "#081D61");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Curva
  ctx.save();
  ctx.scale(W / 1725, H / 2156);
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 92;
  ctx.lineCap = "round";
  ctx.stroke(new Path2D(CURVE_PATH));
  ctx.restore();
  // Logotipo
  const logo = await loadImage("/brand/logo-premios-infolinense.png");
  const lw = 620;
  ctx.drawImage(logo, (W - lw) / 2, 90, lw, (lw * logo.height) / logo.width);
  // Etiqueta
  ctx.font = "700 46px Poppins, sans-serif";
  const label = c.name.toUpperCase();
  const tw = ctx.measureText(label).width + 64;
  const ty = 420;
  ctx.fillStyle = c.color;
  ctx.beginPath();
  ctx.roundRect((W - tw) / 2, ty, tw, 92, 26);
  ctx.fill();
  ctx.fillStyle = c.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, W / 2, ty + 49);
  // Retrato
  let y = 560;
  if (w.photo_square || w.photo_portrait) {
    try {
      const img = await loadImage((w.photo_square ?? w.photo_portrait) as string);
      const s = 300;
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, y + s / 2, s / 2, 0, Math.PI * 2);
      ctx.clip();
      const r = Math.max(s / img.width, s / img.height);
      ctx.drawImage(img, W / 2 - (img.width * r) / 2, y + s / 2 - (img.height * r) / 2, img.width * r, img.height * r);
      ctx.restore();
      y += s + 50;
    } catch {
      /* sin foto */
    }
  } else y += 60;
  // Nombre
  ctx.fillStyle = "#FFFFFF";
  ctx.textBaseline = "alphabetic";
  let size = 104;
  ctx.font = `800 ${size}px Raleway, sans-serif`;
  let lines = wrap(ctx, w.name, 900);
  while (lines.length > 2 && size > 64) {
    size -= 8;
    ctx.font = `800 ${size}px Raleway, sans-serif`;
    lines = wrap(ctx, w.name, 900);
  }
  for (const l of lines) {
    y += size;
    ctx.fillText(l, W / 2, y);
  }
  // Premio
  ctx.font = "600 44px Raleway, sans-serif";
  ctx.fillStyle = "#C8F031";
  y += 80;
  ctx.fillText(c.award_title ?? c.name, W / 2, y);
  ctx.font = "600 30px Poppins, sans-serif";
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  ctx.fillText(c.votable ? "PREMIO POR VOTACIÓN POPULAR" : "RECONOCIMIENTO DE LA REDACCIÓN", W / 2, H - 120);
  ctx.font = "500 28px Raleway, sans-serif";
  ctx.fillText("premios.infolinense.com", W / 2, H - 72);
}

export function WinnerPage({ data }: { data: WinnerData; site: SiteInfo }) {
  const { award } = data;
  const c = award.category;
  const w = award.winner!;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (canvas.current) drawBadge(canvas.current, award).then(() => setReady(true));
  }, [award]);
  const download = () => {
    if (!canvas.current) return;
    const a = document.createElement("a");
    a.href = canvas.current.toDataURL("image/png");
    a.download = `premios-infolinense-2026-${w.slug}.png`;
    a.click();
  };
  return (
    <Section className="pt-8">
      <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
        <Portrait nominee={w} color={c.color} priority />
        <div>
          <CategoryTag category={c} size="lg" />
          <p className="kicker mt-5 text-lime">{c.votable ? "Premio por votación popular" : "Reconocimiento de la redacción"} · 2026</p>
          <h1 className="display mt-3 text-[clamp(2.6rem,9vw,5rem)]">{w.name}</h1>
          {w.subtitle && <p className="mt-2 text-xl font-semibold text-mist">{w.subtitle}</p>}
          {c.award_title && <p className="mt-6 text-2xl font-extrabold">{c.award_title}</p>}
          {award.reason && <p className="mt-4 text-[1.15rem] leading-snug text-white/90">{award.reason}</p>}
          <div className="mt-8 flex flex-wrap gap-3">
            <ShareButton title={`${w.name} · Premios InfoLinense 2026`} text={`${w.name} gana el premio ${c.name} de los Premios InfoLinense 2026`} path={`/ganadores/${w.slug}`} />
            <Link href={`/nominados/${w.slug}`} className="btn btn-ghost">
              Ver la candidatura
            </Link>
          </div>

          <section className="mt-12 rounded-[2rem] bg-night/45 p-6 ring-1 ring-white/15">
            <h2 className="text-xl font-extrabold">Distintivo digital</h2>
            <p className="mt-1 text-sm text-mist">Imagen oficial para compartir en redes (1080 × 1350 px).</p>
            <canvas ref={canvas} className="mt-5 aspect-[4/5] w-full max-w-xs rounded-2xl bg-navy" role="img" aria-label={`Distintivo de ${w.name}, ${c.name}`} />
            <button type="button" className="btn btn-lime mt-5" onClick={download} disabled={!ready}>
              Descargar distintivo
            </button>
          </section>
        </div>
      </div>
    </Section>
  );
}
