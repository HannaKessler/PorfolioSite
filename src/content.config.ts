import { defineCollection, reference } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const projects = defineCollection({
  loader: glob({ base: "./src/content/projects", pattern: "**/*.md" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    /** Line under the title on the project page. The card uses description. */
    tagline: z.string().optional(),
    pubDate: z.coerce.date(),
    featured: z.boolean().default(false),
    /** "demo" for small interactive demos, "project" for real tools, "techart" for tech art pieces; picks the home page section. */
    kind: z.enum(["demo", "project", "techart"]).default("demo"),
    listed: z.boolean().default(true),
    tags: z.array(z.string()).default([]),
    githubUrl: z.string().url().optional(),
    liveUrl: z.string().url().optional(),
    demoUrl: z.string().optional(),
    /** Development status, e.g. "Work in progress"; adds a WIP marker to the project card. */
    status: z.string().optional(),
    image: z
      .object({
        src: z.string(),
        alt: z.string(),
      })
      .optional(),
    // Tech art pieces only.
    /** The game this was made for: a file name in src/content/games. Its box on /games links here. */
    game: reference("games").optional(),
    /** Skill areas, shown as tags on the card. */
    areas: z.array(z.enum(["shaders", "tools", "rigging", "procedural"])).default([]),
    /** Path to an .mp4 or .webm; image becomes its poster. */
    video: z.string().optional(),
    /** Position in the list, lowest first. */
    order: z.number().default(100),
    role: z.string().optional(),
    credits: z.string().optional(),
  }),
});

const journey = defineCollection({
  loader: glob({ base: "./src/content/journey", pattern: "**/*.md" }),
  schema: z.object({
    title: z.string(),
  }),
});

const devlog = defineCollection({
  loader: glob({ base: "./src/content/devlog", pattern: "**/*.md" }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    /** Project id this entry belongs to. */
    project: z.string().default("unannounced-game"),
  }),
});

/** Projects in Development on /games. The text below the settings is the write-up under the demo. */
const games = defineCollection({
  loader: glob({ base: "./src/content/games", pattern: "**/*.md" }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    image: z.object({ src: z.string(), alt: z.string() }).optional(),
    /** Project whose write-up shows at /games/<file name>, and its dev log at /games/<file name>/dev-log. */
    project: reference("projects").optional(),
    /** Web build's page, in public. It plays at /games/<file name>/demo, and becomes the box's only link. */
    demo: z.string().optional(),
    order: z.number().default(100),
    listed: z.boolean().default(true),
  }),
});

/** Shipped Games on /games. The text below the settings is the write-up in the dropdown. */
const shipped = defineCollection({
  loader: glob({ base: "./src/content/shipped", pattern: "**/*.md" }),
  schema: z.object({
    title: z.string(),
    image: z.string(),
    url: z.string().url(),
    /** Heading of the write-up; the title if left out. */
    studio: z.string().optional(),
    /** Small tags beside the heading, such as the engine and language. */
    tags: z.array(z.string()).default([]),
    order: z.number().default(100),
  }),
});

/** Game Jams on /games, newest first. The text below the settings is the write-up in the dropdown. */
const jams = defineCollection({
  loader: glob({ base: "./src/content/jams", pattern: "**/*.md" }),
  schema: z.object({
    title: z.string(),
    image: z.string(),
    url: z.string().url(),
    /** Small tags beside the title, such as team size, length and engine. */
    tags: z.array(z.string()).default([]),
    /** Text of the link to the game. */
    linkText: z.string().default("See it here."),
    /** Shown to the right of the write-up: one path, or a list of them. */
    screenshot: z.union([z.string(), z.array(z.string())]).default([]),
    /** The day the jam ended. */
    date: z.coerce.date(),
    /** Set to false to take the game off the page. */
    listed: z.boolean().default(true),
  }),
});

export const collections = { projects, journey, devlog, games, shipped, jams };
