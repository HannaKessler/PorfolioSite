import { getCollection, type CollectionEntry } from "astro:content";

/** Skill areas a tech art piece can belong to, and how each is shown. */
export const areas = {
  shaders: "Shaders",
  tools: "Tools",
  rigging: "Rigging",
  procedural: "Procedural",
} as const;

/** Drafts (listed: false) show up in `npm run dev` and are left out of the published site. */
export function isVisible(entry: CollectionEntry<"projects"> | CollectionEntry<"games">) {
  return entry.data.listed || import.meta.env.DEV;
}

export async function getTechArt() {
  return (await getCollection("projects"))
    .filter((project) => project.data.kind === "techart" && isVisible(project))
    .sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title));
}

/** The first row on /games. */
export async function getShippedGames() {
  return (await getCollection("shipped")).sort((a, b) => a.data.order - b.data.order);
}

/** Newest first. */
export async function getJamGames() {
  return (await getCollection("jams", ({ data }) => data.listed)).sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

/** Pages at /games/<file name>, for games that name a project. */
export async function getGamePages() {
  const games = (await getCollection("games")).filter(isVisible);
  return games.flatMap(({ id, data }) => (data.project ? [{ params: { id }, props: { project: data.project } }] : []));
}

/** Pages at /games/<file name>/demo, for games with a playable demo. */
export async function getDemoPages() {
  const games = (await getCollection("games")).filter(isVisible);
  return games.flatMap((game) => (game.data.demo ? [{ params: { id: game.id }, props: { game, demo: game.data.demo } }] : []));
}

/** Dev logs are hidden for now. True brings back their pages, links and place on project pages. */
const showDevLogs: boolean = false;

export async function hasDevLog(projectId: string) {
  return showDevLogs && (await getCollection("devlog")).some((log) => log.data.project === projectId);
}

/** Projects in Development, each with a link to its demo, or links to its write-ups and dev log. */
export async function getDevGames() {
  const games = (await getCollection("games")).filter(isVisible).sort((a, b) => a.data.order - b.data.order);
  const pieces = await getTechArt();
  return Promise.all(games.map(async (game) => {
    const { project } = game.data;
    const page = `/games/${game.id}`;
    if (game.data.demo) return { game, links: [{ href: `${page}/demo`, text: "Demo" }] };
    return {
      game,
      links: [
        ...(project ? [{ href: page, text: "Full Write-Up" }] : []),
        ...pieces
          .filter((piece) => piece.data.game?.id === game.id)
          .map((piece) => ({ href: `/projects/${piece.id}`, text: piece.data.title })),
        ...(project && (await hasDevLog(project.id)) ? [{ href: `${page}/dev-log`, text: "Dev Log" }] : []),
      ],
    };
  }));
}

/** Whether /games has anything on it yet, which decides if it gets a link in the header. */
export async function hasGames() {
  return (await getShippedGames()).length > 0 || (await getTechArt()).length > 0;
}
