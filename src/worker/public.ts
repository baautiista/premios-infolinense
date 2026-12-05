import { nominationsVisible, type Phase } from "../shared/phase";
import type {
  CategoriesData,
  CategoryData,
  HomeData,
  InfoPageData,
  NomineeData,
  PublicCategory,
  PublicNominee,
  RouteName,
  RoutePayload,
  SiteInfo,
  VoteData,
  Winner,
  WinnerData,
  WinnersData,
} from "../shared/types";
import {
  EDITION_ID,
  audit,
  currentPhase,
  loadSettings,
  orderNominees,
  publishedCategories,
  publishedSponsors,
  toPublicCategory,
  toPublicNominee,
  visibleNominees,
  type CategoryRow,
  type NomineeRow,
  type Settings,
} from "./db";
import type { Env } from "./env";

export const DEFAULT_OG = "/brand/og-premios-infolinense.jpg";
const SITE_NAME = "Premios InfoLinense 2026";
const DEFAULT_DESCRIPTION =
  "Premios InfoLinense 2026: reconocimientos a quienes hacen grande a La Línea de la Concepción. Conoce a los nominados y vota a tus favoritos.";

interface Ctx {
  env: Env;
  settings: Settings;
  phase: Phase;
  site: SiteInfo;
  path: string;
}

async function siteInfo(env: Env, settings: Settings, phase: Phase): Promise<SiteInfo> {
  const { results } = await env.DB.prepare("SELECT slug, title FROM pages ORDER BY position, slug").all<{ slug: string; title: string }>();
  return {
    phase: {
      phase,
      announce_at: settings.announce_at,
      voting_opens_at: settings.voting_opens_at,
      voting_closes_at: settings.voting_closes_at,
      // La fecha de resultados solo se comunica; los ganadores siguen ocultos hasta entonces.
      results_at: settings.results_at,
    },
    contact_email: settings.contact_email,
    instagram_url: settings.instagram_url,
    footer_pages: results,
    turnstile_site_key: env.TURNSTILE_SITE_KEY || null,
    random_order: settings.nominee_order === "random",
    now: Date.now(),
  };
}

function page<D>(ctx: Ctx, route: RouteName, data: D, meta: RoutePayload["meta"], status = 200): RoutePayload<D> {
  return { route, path: ctx.path, status, site: ctx.site, data, meta };
}

function notFound(ctx: Ctx): RoutePayload<null> {
  return page(ctx, "not_found", null, { title: `Página no encontrada · ${SITE_NAME}`, description: DEFAULT_DESCRIPTION, noindex: true }, 404);
}

/** Candidaturas públicas por categoría. Las categorías sin votación no muestran candidaturas antes del palmarés. */
function groupNominees(categories: CategoryRow[], nominees: NomineeRow[], phase: Phase) {
  const byCat = new Map<number, NomineeRow[]>();
  for (const n of nominees) {
    const c = categories.find((x) => x.id === n.category_id);
    if (!c) continue;
    if (!c.votable && !(phase === "winners" && c.winner_nominee_id === n.id)) continue;
    if (!nominationsVisible(phase)) continue;
    const list = byCat.get(n.category_id) ?? [];
    list.push(n);
    byCat.set(n.category_id, list);
  }
  return byCat;
}

async function base(env: Env) {
  const [categories, nominees] = await Promise.all([publishedCategories(env.DB), visibleNominees(env.DB)]);
  return { categories, nominees };
}

/** Votos válidos por candidatura. Solo se consulta con los ganadores publicados (caché de 60 s por instancia). */
let voteCache: { at: number; key: string; map: Map<number, number> } | null = null;
async function voteCounts(env: Env, settings: Settings): Promise<Map<number, number>> {
  const key = `${settings.voting_closes_at}|${settings.results_at}`;
  if (voteCache && voteCache.key === key && Date.now() - voteCache.at < 60_000) return voteCache.map;
  const { results } = await env.DB.prepare(
    "SELECT v.nominee_id, COUNT(*) AS n FROM votes v JOIN ballots b ON b.id = v.ballot_id WHERE b.status = 'valid' GROUP BY v.nominee_id",
  ).all<{ nominee_id: number; n: number }>();
  const map = new Map(results.map((r) => [r.nominee_id, r.n]));
  voteCache = { at: Date.now(), key, map };
  return map;
}

function winnersFrom(categories: CategoryRow[], byCat: Map<number, NomineeRow[]>, settings: Settings, counts?: Map<number, number>): Winner[] {
  return categories
    .filter((c) => c.winner_nominee_id)
    .map((c) => {
      const list = byCat.get(c.id) ?? [];
      const winner = list.find((n) => n.id === c.winner_nominee_id);
      const co = c.co_winner_nominee_id ? list.find((n) => n.id === c.co_winner_nominee_id) : undefined;
      const ordered = counts
        ? [...list].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || a.name.localeCompare(b.name, "es"))
        : orderNominees(list, settings.nominee_order);
      const votes = counts && c.votable ? Object.fromEntries(list.map((n) => [n.id, counts.get(n.id) ?? 0])) : undefined;
      return {
        category: toPublicCategory(c, list.length),
        nominees: ordered.map(toPublicNominee),
        winner: winner ? toPublicNominee(winner) : null,
        ...(co ? { coWinner: toPublicNominee(co) } : {}),
        reason: c.winner_reason,
        ...(votes ? { votes, total: Object.values(votes).reduce((s, n) => s + n, 0) } : {}),
      };
    })
    .filter((w) => w.winner)
    // El reconocimiento de la redacción cierra la presentación.
    .sort((a, b) => Number(b.category.votable) - Number(a.category.votable) || a.category.position - b.category.position);
}

/**
 * Ganadores automáticos: al publicar resultados, cada categoría con votación que aún no tenga
 * ganador elegido en el panel recibe la candidatura con más votos válidos (papeletas «valid»).
 * Si hay empate en cabeza o ningún voto, se deja sin ganador para que decida la organización.
 * Lo elegido a mano en el panel nunca se sobrescribe.
 */
let autoWinnersDone = false;
async function ensureAutoWinners(env: Env) {
  if (autoWinnersDone) return;
  const { results: pending } = await env.DB.prepare(
    "SELECT id FROM categories WHERE edition_id = ?1 AND published = 1 AND votable = 1 AND winner_nominee_id IS NULL",
  )
    .bind(EDITION_ID)
    .all<{ id: number }>();
  if (!pending.length) {
    autoWinnersDone = true;
    return;
  }
  const ids = pending.map((r) => r.id);
  const { results: counts } = await env.DB.prepare(
    `SELECT v.category_id, v.nominee_id, COUNT(*) AS n
       FROM votes v JOIN ballots b ON b.id = v.ballot_id
       JOIN nominees n ON n.id = v.nominee_id
      WHERE b.status = 'valid' AND n.published = 1 AND n.is_alternate = 0
        AND v.category_id IN (${ids.map(() => "?").join(",")})
      GROUP BY v.category_id, v.nominee_id`,
  )
    .bind(...ids)
    .all<{ category_id: number; nominee_id: number; n: number }>();
  const now = new Date().toISOString();
  let unresolved = 0;
  for (const id of ids) {
    const rows = counts.filter((r) => r.category_id === id).sort((x, y) => y.n - x.n);
    if (!rows.length || (rows[1] && rows[1].n === rows[0].n)) {
      unresolved++;
      continue;
    }
    const res = await env.DB.prepare("UPDATE categories SET winner_nominee_id = ?1, updated_at = ?2 WHERE id = ?3 AND winner_nominee_id IS NULL")
      .bind(rows[0].nominee_id, now, id)
      .run();
    if (res.meta.changes) {
      await audit(env.DB, {
        actor: "sistema",
        action: "category.winner.auto",
        entity: "category",
        entity_id: id,
        reason: "Publicación automática: candidatura con más votos válidos.",
        after: { winner_nominee_id: rows[0].nominee_id, votes: rows.map((r) => [r.nominee_id, r.n]) },
      });
    }
  }
  if (!unresolved) autoWinnersDone = true;
}

export async function loadRoute(env: Env, url: URL): Promise<RoutePayload<unknown>> {
  const settings = await loadSettings(env.DB);
  const phase = currentPhase(settings);
  if (phase === "winners" && settings.auto_winners === "1") await ensureAutoWinners(env);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const ctx: Ctx = { env, settings, phase, site: await siteInfo(env, settings, phase), path };
  const seg = path.split("/").filter(Boolean).map((s) => decodeURIComponent(s));

  if (path === "/") return home(ctx);
  if (seg[0] === "categorias" && seg.length === 1) return categoriesPage(ctx);
  if (seg[0] === "categorias" && seg.length === 2) return categoryPage(ctx, seg[1]);
  if (seg[0] === "nominados" && seg.length === 2) return nomineePage(ctx, seg[1]);
  if (seg[0] === "votar" && seg.length === 1) return votePage(ctx);
  if (seg[0] === "comprobante" && seg.length === 1)
    return page(ctx, "receipt", null, { title: `Comprobar papeleta · ${SITE_NAME}`, description: "Comprueba que tu papeleta está registrada.", noindex: true });
  if (seg[0] === "ganadores" && seg.length === 1) return winnersPage(ctx, "winners");
  if (seg[0] === "palmares" && seg.length === 1) return winnersPage(ctx, "palmares");
  if (seg[0] === "ganadores" && seg.length === 2) return winnerPage(ctx, seg[1]);
  if (seg.length === 1 && /^[a-z0-9-]{2,60}$/.test(seg[0])) return infoPage(ctx, seg[0]);
  return notFound(ctx);
}

async function home(ctx: Ctx): Promise<RoutePayload<HomeData>> {
  const { categories, nominees } = await base(ctx.env);
  const byCat = groupNominees(categories, nominees, ctx.phase);
  const visible = [...byCat.values()].flat();
  const withPhoto = visible.filter((n) => n.photo_portrait || n.photo_square);
  const mosaic = orderNominees(withPhoto, "random").slice(0, 7).map(toPublicNominee);
  return page(
    ctx,
    "home",
    {
      categories: categories.map((c) => toPublicCategory(c, (byCat.get(c.id) ?? []).length)),
      mosaic,
      sponsors: await publishedSponsors(ctx.env.DB),
      totalNominees: visible.length,
    },
    { title: `${SITE_NAME} · Hay gente que hace grande a La Línea`, description: DEFAULT_DESCRIPTION, image: DEFAULT_OG, canonical: "/" },
  );
}

async function categoriesPage(ctx: Ctx): Promise<RoutePayload<CategoriesData>> {
  const { categories, nominees } = await base(ctx.env);
  const byCat = groupNominees(categories, nominees, ctx.phase);
  return page(
    ctx,
    "categories",
    { categories: categories.map((c) => toPublicCategory(c, (byCat.get(c.id) ?? []).length)) },
    {
      title: `Categorías · ${SITE_NAME}`,
      description: "Las categorías de los Premios InfoLinense 2026 y sus candidaturas.",
      image: DEFAULT_OG,
      canonical: "/categorias",
    },
  );
}

async function categoryPage(ctx: Ctx, slug: string): Promise<RoutePayload<CategoryData | null>> {
  const { categories, nominees } = await base(ctx.env);
  const idx = categories.findIndex((c) => c.slug === slug);
  if (idx < 0) return notFound(ctx);
  const c = categories[idx];
  const byCat = groupNominees(categories, nominees, ctx.phase);
  const list = byCat.get(c.id) ?? [];
  const ordered = orderNominees(list, ctx.settings.nominee_order).map(toPublicNominee);
  const pub = toPublicCategory(c, list.length);
  const prev = categories[idx - 1];
  const next = categories[idx + 1];
  return page(
    ctx,
    "category",
    {
      category: pub,
      nominees: ordered,
      hidden: !nominationsVisible(ctx.phase),
      winnerId: ctx.phase === "winners" ? c.winner_nominee_id : null,
      prev: prev ? { slug: prev.slug, name: prev.name } : null,
      next: next ? { slug: next.slug, name: next.name } : null,
    },
    {
      title: `${c.name}${c.award_title ? ` · ${c.award_title}` : ""} · ${SITE_NAME}`,
      description: c.question ?? `Candidaturas de la categoría ${c.name} de los Premios InfoLinense 2026.`,
      image: ordered.find((n) => n.photo_wide)?.photo_wide ?? DEFAULT_OG,
      canonical: `/categorias/${c.slug}`,
    },
  );
}

async function nomineePage(ctx: Ctx, slug: string): Promise<RoutePayload<NomineeData | null>> {
  if (!nominationsVisible(ctx.phase)) return notFound(ctx);
  const { categories, nominees } = await base(ctx.env);
  const byCat = groupNominees(categories, nominees, ctx.phase);
  const n = [...byCat.values()].flat().find((x) => x.slug === slug);
  if (!n) return notFound(ctx);
  const c = categories.find((x) => x.id === n.category_id) as CategoryRow;
  const siblings = (byCat.get(c.id) ?? []).filter((x) => x.id !== n.id);
  const pub = toPublicNominee(n);
  const desc = n.reason ?? `${n.name}, candidatura a ${c.name} en los Premios InfoLinense 2026.`;
  return page(
    ctx,
    "nominee",
    {
      nominee: pub,
      category: toPublicCategory(c, (byCat.get(c.id) ?? []).length),
      siblings: orderNominees(siblings, ctx.settings.nominee_order).map((s) => ({ slug: s.slug, name: s.name })),
      isWinner: ctx.phase === "winners" && c.winner_nominee_id === n.id,
    },
    {
      title: `${n.name} · ${c.name} · ${SITE_NAME}`,
      description: desc.slice(0, 200),
      image: pub.photo_wide ?? DEFAULT_OG,
      canonical: `/nominados/${n.slug}`,
    },
  );
}

async function votePage(ctx: Ctx): Promise<RoutePayload<VoteData>> {
  const { categories, nominees } = await base(ctx.env);
  const byCat = groupNominees(categories, nominees, ctx.phase);
  const data: VoteData = {
    categories: categories
      .filter((c) => c.votable && (byCat.get(c.id) ?? []).length >= 2)
      .map((c) => ({
        ...toPublicCategory(c, (byCat.get(c.id) ?? []).length),
        nominees: orderNominees(byCat.get(c.id) ?? [], ctx.settings.nominee_order).map(toPublicNominee),
      })),
  };
  return page(ctx, "vote", data, {
    title: `Vota · ${SITE_NAME}`,
    description: "Elige a tus favoritos en cada categoría de los Premios InfoLinense 2026.",
    image: DEFAULT_OG,
    canonical: "/votar",
  });
}

async function winnersPage(ctx: Ctx, route: "winners" | "palmares"): Promise<RoutePayload<WinnersData>> {
  const published = ctx.phase === "winners";
  let awards: Winner[] = [];
  if (published) {
    const { categories, nominees } = await base(ctx.env);
    awards = winnersFrom(categories, groupNominees(categories, nominees, ctx.phase), ctx.settings, await voteCounts(ctx.env, ctx.settings));
  }
  return page(ctx, route, { awards, published }, {
    title: route === "winners" ? `Descubre a los ganadores · ${SITE_NAME}` : `Palmarés · ${SITE_NAME}`,
    description: published ? "Ganadores de los Premios InfoLinense 2026." : "Los ganadores se publicarán en esta página en la fecha oficial.",
    image: DEFAULT_OG,
    canonical: route === "winners" ? "/ganadores" : "/palmares",
  });
}

async function winnerPage(ctx: Ctx, slug: string): Promise<RoutePayload<WinnerData | null>> {
  if (ctx.phase !== "winners") return notFound(ctx);
  const { categories, nominees } = await base(ctx.env);
  let award = winnersFrom(categories, groupNominees(categories, nominees, ctx.phase), ctx.settings, await voteCounts(ctx.env, ctx.settings)).find(
    (w) => w.winner?.slug === slug || w.coWinner?.slug === slug,
  );
  // Premio compartido: la página de cada ganador le muestra a él en primer lugar
  if (award?.coWinner?.slug === slug) award = { ...award, winner: award.coWinner, coWinner: award.winner };
  if (!award || !award.winner) return notFound(ctx);
  return page(ctx, "winner", { award }, {
    title: `${award.winner.name}, ${award.category.name} · ${SITE_NAME}`,
    description: award.reason ?? `${award.winner.name} gana el premio ${award.category.name} de los Premios InfoLinense 2026.`,
    image: award.winner.photo_wide ?? DEFAULT_OG,
    canonical: `/ganadores/${slug}`,
  });
}

async function infoPage(ctx: Ctx, slug: string): Promise<RoutePayload<InfoPageData | null>> {
  const p = await ctx.env.DB.prepare("SELECT slug, title, summary, body, status, updated_at FROM pages WHERE slug = ?1")
    .bind(slug)
    .first<InfoPageData>();
  if (!p) return notFound(ctx);
  return page(ctx, "page", p, {
    title: `${p.title} · ${SITE_NAME}`,
    description: p.summary ?? p.title,
    image: DEFAULT_OG,
    canonical: `/${p.slug}`,
  });
}

/** Lista de URL para el sitemap. */
export async function sitemapPaths(env: Env): Promise<string[]> {
  const settings = await loadSettings(env.DB);
  const phase = currentPhase(settings);
  const { categories, nominees } = await base(env);
  const byCat = groupNominees(categories, nominees, phase);
  const { results: pages } = await env.DB.prepare("SELECT slug FROM pages").all<{ slug: string }>();
  const paths = ["/", "/categorias", ...categories.map((c) => `/categorias/${c.slug}`), ...pages.map((p) => `/${p.slug}`)];
  if (nominationsVisible(phase)) paths.push(...[...byCat.values()].flat().map((n) => `/nominados/${n.slug}`));
  if (phase === "voting") paths.push("/votar");
  if (phase === "winners") {
    paths.push("/ganadores", "/palmares");
    for (const w of winnersFrom(categories, byCat, settings)) {
      if (w.winner) paths.push(`/ganadores/${w.winner.slug}`);
      if (w.coWinner) paths.push(`/ganadores/${w.coWinner.slug}`);
    }
  }
  return paths;
}

export type { PublicCategory, PublicNominee };
