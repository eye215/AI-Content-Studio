import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { ModelTask } from "../../../supabase/functions/instatoon-phase1/model-roles";
import type { SessionIdentity } from "../auth/session";
import { StudioError } from "../errors";
import { privateFile } from "../reels/files";
import { mediaCommand, probe, sha256 } from "../reels/render";
import type { InstatoonClient } from "./client";

const caption = z
  .string()
  .min(1)
  .max(100)
  .refine((s) => !/[{}\\\r\n]/.test(s));
export const planSchema = z
  .object({
    version: z.literal(1),
    episodeId: z.uuid(),
    episodeNo: z.number().int().min(0).max(20),
    title: caption,
    synopsis: z.string().min(1).max(4000),
    character: z.object({
      id: z.uuid(),
      name: z.string().min(1),
      style: z.record(z.string(), z.unknown()),
    }),
    scenes: z
      .array(
        z.object({
          sceneNo: z.number().int().positive(),
          caption,
          durationSeconds: z.number().min(2).max(6),
          imagePrompt: z.string().min(1).max(4000),
          direction: z.enum([
            "rest",
            "desk",
            "ideas",
            "overload",
            "work",
            "tired",
            "pause",
            "resolve",
          ]),
        }),
      )
      .min(1)
      .max(10),
    post: z.string().min(1).max(2200),
    origin: z.enum(["existing-storyboard", "nvidia"]),
  })
  .superRefine((p, ctx) => {
    if (
      p.scenes.some((s, i) => s.sceneNo !== i + 1) ||
      p.scenes.reduce((n, s) => n + s.durationSeconds, 0) > 60
    )
      ctx.addIssue({ code: "custom", message: "INVALID_TIMELINE" });
  });
export type ToonPlan = z.infer<typeof planSchema>;
export function createPlan(
  episode: Record<string, unknown>,
  character: Record<string, unknown>,
  scenes: Record<string, unknown>[],
): ToonPlan {
  if (episode.character_id !== character.id)
    throw new StudioError("INSTATOON_CHARACTER_MISMATCH");
  const ordered = scenes
    .filter((s) => s.episode_id === episode.id)
    .sort((a, b) => Number(a.scene_no) - Number(b.scene_no));
  if (!ordered.length) throw new StudioError("INSTATOON_STORYBOARD_REQUIRED");
  const directions = [
    "rest",
    "desk",
    "ideas",
    "overload",
    "work",
    "tired",
    "pause",
    "resolve",
  ] as const;
  return planSchema.parse({
    version: 1,
    episodeId: episode.id,
    episodeNo: episode.episode_no,
    title: episode.title,
    synopsis: episode.synopsis,
    character: {
      id: character.id,
      name: character.name,
      style: character.style,
    },
    scenes: ordered.map((s, i) => ({
      sceneNo: Number(s.scene_no),
      caption: s.caption || s.dialogue,
      durationSeconds: Number(s.duration_seconds) || 3,
      imagePrompt: `${JSON.stringify(character.style)}. Same character ${character.name}. Scene ${i + 1}: ${s.visual_prompt || s.caption || s.dialogue}. Vertical 9:16, no text, no lettering, no watermark.`,
      direction: directions[i % directions.length],
    })),
    post: `EP.${String(episode.episode_no).padStart(2, "0")} ${episode.title}\n\n${ordered.map((s) => s.caption || s.dialogue).join("\n")}\n\n#다잘하고싶은데요 #다해 #인스타툰`,
    origin: "existing-storyboard",
  });
}
export async function loadPlan(
  client: InstatoonClient,
  identity: SessionIdentity,
  id: string,
) {
  const episodes = (await client.list(identity, "episodes")).rows,
    episode = episodes.find((e) => e.id === id);
  if (!episode) throw new StudioError("NOT_FOUND");
  const [characters, scenes] = await Promise.all([
    client.list(identity, "characters"),
    allRows(client, identity, "scenes"),
  ]);
  const character = characters.rows.find(
    (c) => c.id === episode.fields.character_id,
  );
  if (!character) throw new StudioError("INSTATOON_CHARACTER_MISMATCH");
  return createPlan(
    episode.fields,
    character.fields,
    scenes.map((s) => s.fields),
  );
}
async function allRows(
  client: InstatoonClient,
  identity: SessionIdentity,
  table: "scenes",
) {
  const first = await client.list(identity, table),
    rows = [...first.rows];
  if (first.total === null || first.total > 200)
    throw new StudioError("INSTATOON_SCHEMA_UNVERIFIED");
  for (let p = 1; rows.length < first.total; p++) {
    const next = await client.list(identity, table, p);
    if (!next.rows.length) throw new StudioError("INSTATOON_RESPONSE_INVALID");
    rows.push(...next.rows);
  }
  return rows;
}
const xml = (s: string) =>
  s.replace(
    /[<>&"']/g,
    (c) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        '"': "&quot;",
        "'": "&apos;",
      })[c] || c,
  );
/** Built-in vector artwork, explicitly labelled in UI. Not an NVIDIA inference or reference-image match. No text is burned into the artwork. */
export function illustrationSvg(plan: ToonPlan, index: number) {
  const s = plan.scenes[index];
  if (!s) throw new StudioError("INVALID_REQUEST");
  const rehearsal = /rehears|theat(?:er|re)|singing|stage|musical/i.test(
    s.imagePrompt,
  );
  const desk =
      !rehearsal &&
      ["desk", "ideas", "overload", "work", "tired"].includes(s.direction),
    tired = s.direction === "tired" || s.direction === "overload";
  const arms =
    s.direction === "resolve"
      ? '<path d="M400 1000 Q260 900 310 790 M680 1000 Q820 900 770 790"/>'
      : '<path d="M400 1000 Q350 1060 380 1130 M680 1000 Q730 1060 700 1130"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920"><title>${xml(plan.character.name)} · 기본 벡터 작화 · ${s.sceneNo}</title><defs><filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="linear" slope=".06"/></feComponentTransfer></filter></defs><rect width="1080" height="1920" fill="#f8f1e5"/><rect width="1080" height="1920" filter="url(#paper)" opacity=".5"/><circle cx="900" cy="420" r="250" fill="#e9d9c2" opacity=".35"/><path d="M90 1400 Q540 1370 990 1400" fill="none" stroke="#d3bea5" stroke-width="4"/>
 ${rehearsal ? '<path d="M70 400 L70 1300 Q170 1180 220 450Z M1010 400 L1010 1300 Q910 1180 860 450Z" fill="#ccad96" opacity=".65"/><ellipse cx="540" cy="1410" rx="360" ry="45" fill="#e7d7c0"/>' : ""}
 <g stroke="#4c3027" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">
 ${rehearsal ? '<circle cx="540" cy="500" r="102" fill="#4c3027"/><path d="M350 760 Q290 540 465 540 Q610 500 715 620 L730 835 L650 925 L420 925Z" fill="#4c3027"/>' : '<path d="M325 820 Q265 590 365 550 Q400 460 540 480 Q700 465 750 600 Q790 730 760 850 Q815 935 755 1025 Q800 1120 735 1170 Q760 1250 700 1240 Q650 1200 640 1080 L430 1080 Q410 1240 350 1230 Q285 1200 320 1130 Q270 1060 320 1000 Q285 930 325 850Z" fill="#4c3027"/>'}
 <path d="M440 1120 L430 1370 L520 1370 L540 1180 L560 1370 L650 1370 L640 1120Z" fill="#65493a"/><path d="M430 1360 L410 1400 L515 1400 L520 1360 M560 1360 L565 1400 L670 1400 L650 1360" fill="#4c3027"/>
 <path d="M425 925 Q540 890 655 925 L700 1145 Q540 1190 380 1145Z" fill="#fff9e9"/><path d="M488 916 Q540 945 592 916 M405 1135 Q540 1170 675 1135 M410 1122 L410 1146 M432 1128 L432 1151 M454 1134 L454 1157 M476 1138 L476 1160 M498 1141 L498 1163 M520 1143 L520 1165 M542 1143 L542 1165 M564 1141 L564 1163 M586 1138 L586 1160 M608 1134 L608 1157 M630 1128 L630 1151 M652 1122 L652 1146" fill="none" stroke="#c9bba4" stroke-width="3"/>${arms}
 <ellipse cx="540" cy="760" rx="190" ry="180" fill="#ffdfc3"/><path d="M350 740 Q310 550 500 550 Q680 500 737 725 Q640 640 575 605 Q500 670 350 740Z" fill="#4c3027"/>
 ${!rehearsal ? '<path d="M347 800 Q305 870 350 930 Q305 1000 350 1070 Q320 1140 360 1195 M730 800 Q775 875 735 940 Q780 1000 735 1070 Q760 1140 720 1200" fill="none" stroke="#795343" stroke-width="5"/>' : ""}
 <ellipse cx="460" cy="778" rx="10" ry="15" fill="#251a18" stroke="none"/><ellipse cx="620" cy="778" rx="10" ry="15" fill="#251a18" stroke="none"/>
 <ellipse cx="415" cy="824" rx="32" ry="19" fill="#efaf94" stroke="none"/><ellipse cx="665" cy="824" rx="32" ry="19" fill="#efaf94" stroke="none"/>
 <path d="M505 850 Q540 ${tired ? 830 : 885} 575 850" fill="none"/>
 ${tired ? '<path d="M432 745 L480 752 M600 752 L648 745" fill="none"/>' : ""}
 ${desk ? '<path d="M185 1140 L895 1140 L925 1190 L155 1190Z" fill="#bd9472"/><path d="M225 1190 L225 1410 M855 1190 L855 1410"/><path d="M390 970 L695 970 L660 1140 L425 1140Z" fill="#c4c1bd"/><circle cx="540" cy="1050" r="16" fill="#f8f1e5" stroke="none"/>' : ""}
 ${s.direction === "ideas" ? '<path d="M800 600 Q870 520 930 600 Q950 650 890 690 L850 690Z" fill="#f8d97d"/><path d="M850 714 L890 714 M870 480 L870 450 M970 540 L1000 520"/>' : ""}
 ${s.direction === "overload" || s.direction === "work" ? '<path d="M120 790 L265 770 L285 925 L140 945Z M830 795 L980 815 L960 965 L810 945Z" fill="#fff9e9"/><circle cx="210" cy="855" r="20" fill="#e8d7bd" stroke-width="3"/><path d="M855 880 L885 830 L915 890Z" fill="#e8d7bd" stroke-width="3"/>' : ""}
 ${s.direction === "rest" ? '<path d="M95 1145 Q100 1080 300 1095 L340 1260 L780 1260 L820 1095 Q1000 1080 985 1190 L955 1400 L135 1400Z" fill="#d9bda3"/>' : ""}
 </g></svg>`;
}
export function formatEpisodePost(
  episodeNo: number,
  title: string,
  body: string,
  series: string,
  name: string,
) {
  const prefix = `EP.${String(episodeNo).padStart(2, "0")} ${title}`;
  let text = body
    .replace(/#(?:시리즈이름|시리즈명|캐릭터이름|캐릭터명)(?=\s|$)/g, "")
    .replace(/\(Episode\s+\d+:[^)]*\)/g, "")
    .trim();
  if (!text.startsWith(prefix)) text = `${prefix}\n\n${text}`;
  const tags = [series, name]
    .map((x) => x.replace(/\s+/g, ""))
    .filter(Boolean)
    .map((x) => `#${x}`)
    .filter((tag) => !text.includes(tag));
  if (tags.length) text += `\n\n${tags.join(" ")}`;
  return text;
}
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const toonManifestSchema = z
  .object({
    schemaVersion: z.literal(2),
    concept: z.literal("instatoon"),
    workspaceId: z.uuid(),
    channelId: z.uuid(),
    revisionOf: hash.optional(),
    plan: planSchema,
    artwork: z.literal("built-in-vector"),
    renderer: z.literal("raster-svg-1").optional(),
    files: z
      .array(
        z.object({
          name: z.string().regex(/^scene-[0-9]+\.svg$/),
          sha256: hash,
        }),
      )
      .min(1)
      .max(10),
  })
  .superRefine((m, ctx) => {
    if (
      m.files.length !== m.plan.scenes.length ||
      m.files.some((f, i) => f.name !== `scene-${i + 1}.svg`)
    )
      ctx.addIssue({ code: "custom", message: "ARTWORK_MISMATCH" });
  });
export async function renderToon(
  planInput: unknown,
  workspaceId: string,
  channelId: string,
  outputRoot = "private/reels",
  revisionOf?: string,
) {
  const plan = planSchema.parse(planInput),
    art = plan.scenes.map((_, i) => illustrationSvg(plan, i)),
    manifest = toonManifestSchema.parse({
      schemaVersion: 2,
      concept: "instatoon",
      workspaceId,
      channelId,
      revisionOf,
      plan,
      artwork: "built-in-vector",
      renderer: "raster-svg-1",
      files: art.map((s, i) => ({
        name: `scene-${i + 1}.svg`,
        sha256: createHash("sha256").update(s).digest("hex"),
      })),
    });
  const id = createHash("sha256")
      .update(JSON.stringify(manifest))
      .digest("hex"),
    dir = join(outputRoot, workspaceId, channelId, id);
  await mkdir(join(outputRoot, workspaceId, channelId), {
    recursive: true,
    mode: 0o700,
  });
  try {
    await mkdir(dir, { mode: 0o700 });
  } catch {
    throw new StudioError("RENDER_EXISTS_OR_IN_PROGRESS");
  }
  try {
    for (let i = 0; i < art.length; i++)
      await writeFile(join(dir, manifest.files[i].name), art[i], {
        mode: 0o600,
      });
    // Rasterize artwork once; replaying an SVG paper filter for every video frame is wasteful.
    for (let i = 0; i < art.length; i++)
      await mediaCommand(
        "ffmpeg",
        [
          "-nostdin",
          "-v",
          "error",
          "-i",
          manifest.files[i].name,
          "-frames:v",
          "1",
          `scene-${i + 1}.png`,
        ],
        dir,
      );
    const duration = plan.scenes.reduce((n, s) => n + s.durationSeconds, 0);
    let at = 0;
    const cues = plan.scenes.map((s) => {
      const start = at;
      at += s.durationSeconds;
      return { startMs: start * 1000, endMs: at * 1000, text: s.caption };
    });
    const stamp = (ms: number) => {
      const c = Math.round(ms / 10);
      return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, "0")}:${String(Math.floor(c / 100) % 60).padStart(2, "0")}.${String(c % 100).padStart(2, "0")}`;
    };
    const ass = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Noto Sans CJK KR,57,&H0027304C,&H0027304C,&H00E5F1F8,&H00E5F1F8,1,0,0,0,100,100,0,0,1,0,0,2,95,95,270,1\nStyle: Brand,Noto Sans CJK KR,42,&H006B7890,&H006B7890,&H00E5F1F8,&H00E5F1F8,0,0,0,0,100,100,0,0,1,0,0,8,90,90,180,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,${stamp(duration * 1000)},Brand,,0,0,0,,다 잘하고 싶은데요 · EP.${String(plan.episodeNo).padStart(2, "0")}\n${cues.map((c) => `Dialogue: 0,${stamp(c.startMs)},${stamp(c.endMs)},Default,,0,0,0,,${c.text}`).join("\n")}\n`;
    await writeFile(join(dir, "captions.ass"), ass, { mode: 0o600 });
    const args = plan.scenes.flatMap((s, i) => [
      "-loop",
      "1",
      "-framerate",
      "30",
      "-t",
      String(s.durationSeconds),
      "-i",
      `scene-${i + 1}.png`,
    ]);
    const filter =
      plan.scenes
        .map(
          (_, i) =>
            `[${i}:v]scale=1080:1920,setsar=1,fps=30,format=yuv420p[v${i}]`,
        )
        .join(";") +
      `;${plan.scenes.map((_, i) => `[v${i}]`).join("")}concat=n=${plan.scenes.length}:v=1:a=0,ass=captions.ass[v]`;
    await mediaCommand(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        ...args,
        "-f",
        "lavfi",
        "-i",
        "anullsrc=channel_layout=stereo:sample_rate=48000",
        "-filter_complex_threads",
        "1",
        "-filter_complex",
        filter,
        "-map",
        "[v]",
        "-map",
        `${plan.scenes.length}:a`,
        "-t",
        String(duration),
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-threads",
        "2",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        "-y",
        "pending.mp4",
      ],
      dir,
    );
    const qc = await probe(join(dir, "pending.mp4"));
    if (
      !qc.streams.some(
        (s) =>
          s.codec_type === "video" &&
          s.codec_name === "h264" &&
          s.width === 1080 &&
          s.height === 1920,
      ) ||
      !qc.streams.some((s) => s.codec_name === "aac") ||
      Math.abs(Number(qc.format.duration) - duration) > 0.1
    )
      throw new StudioError("OUTPUT_QC_FAILED");
    await mediaCommand(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-xerror",
        "-i",
        "pending.mp4",
        "-f",
        "null",
        "-",
      ],
      dir,
    );
    await mediaCommand(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-i",
        "pending.mp4",
        "-frames:v",
        "1",
        "-y",
        "cover.jpg",
      ],
      dir,
    );
    await rename(join(dir, "pending.mp4"), join(dir, "video.mp4"));
    await writeFile(join(dir, "post.txt"), plan.post, { mode: 0o600 });
    await writeFile(
      join(dir, "manifest.json"),
      JSON.stringify(manifest, null, 2),
      { mode: 0o600 },
    );
    const receipt = {
      id,
      workspaceId,
      channelId,
      title: `EP.${String(plan.episodeNo).padStart(2, "0")} ${plan.title}`,
      status: "rendered",
      sha256: await sha256(join(dir, "video.mp4")),
      postSha256: await sha256(join(dir, "post.txt")),
      durationMs: duration * 1000,
      createdAt: new Date().toISOString(),
      humanReview: "pending",
      artwork: "built-in-vector",
      nvidiaImageGenerated: false,
      audio: "silent",
      qc,
      publication: { status: "manual-download-only" },
    };
    await writeFile(
      join(dir, "receipt.json"),
      JSON.stringify(receipt, null, 2),
      { mode: 0o600 },
    );
    return receipt;
  } catch (e) {
    await rm(join(dir, "pending.mp4"), { force: true });
    await writeFile(
      join(dir, "failure.json"),
      JSON.stringify({
        status: "failed",
        code: e instanceof StudioError ? e.code : "RENDER_FAILED",
      }),
      { mode: 0o600 },
    );
    throw e;
  }
}
export async function verifyToonArtifact(
  workspaceId: string,
  channelId: string,
  id: string,
  root: string,
) {
  const path = async (name: string) =>
    privateFile(root, join(workspaceId, channelId, id, name));
  const m = toonManifestSchema.parse(
      JSON.parse(await readFile(await path("manifest.json"), "utf8")),
    ),
    r = JSON.parse(await readFile(await path("receipt.json"), "utf8"));
  if (
    m.workspaceId !== workspaceId ||
    m.channelId !== channelId ||
    r.id !== id ||
    r.workspaceId !== workspaceId ||
    r.channelId !== channelId ||
    r.durationMs !==
      m.plan.scenes.reduce((n, s) => n + s.durationSeconds * 1000, 0) ||
    createHash("sha256").update(JSON.stringify(m)).digest("hex") !== id
  )
    throw new StudioError("REVIEW_ARTIFACT_CHANGED");
  for (const f of [
    ...m.files,
    { name: "video.mp4", sha256: r.sha256 },
    { name: "post.txt", sha256: r.postSha256 },
  ])
    if ((await sha256(await path(f.name))) !== f.sha256)
      throw new StudioError("REVIEW_ARTIFACT_CHANGED");
  return {
    renderKey: id,
    workspaceId,
    channelId,
    videoHash: r.sha256 as string,
    parentKey: m.revisionOf || null,
  };
}
export async function nvidiaProduction(
  client: InstatoonClient,
  identity: SessionIdentity,
  action: "test",
  options?: { task?: ModelTask; alternative?: "glm" },
) {
  if (identity.role !== "admin") throw new StudioError("FORBIDDEN");
  const { value } = await client.request(identity, "/instatoon/production", {
    method: "POST",
    diagnostic: true,
    production: true,
    body: JSON.stringify({ action, ...options }),
  });
  return value;
}
