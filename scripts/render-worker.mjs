#!/usr/bin/env node
// GitHub Actions renderer for the web studio.
// Claims queued render jobs from the Worker (GitHub OIDC auth, no stored secret),
// downloads scene images + narration from R2 through the Worker, composes a
// 1080x1920 MP4 with FFmpeg (Ken Burns motion, voice-aligned subtitles,
// brand-coloured headline, yellow hook keyword) and uploads cover + video.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE =
  process.env.STUDIO_URL ?? "https://ai-content-studio.eye215.workers.dev";
const AUDIENCE = "ai-content-studio-render";
const FPS = 30;
const W = 1080;
const H = 1920;
const HERE = dirname(fileURLToPath(import.meta.url));

async function oidc() {
  const url = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  url.searchParams.set("audience", AUDIENCE);
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}`,
    },
  });
  if (!res.ok) throw new Error(`OIDC_${res.status}`);
  return (await res.json()).value;
}
async function api(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${await oidc()}`,
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`API_${res.status} ${path} ${body.slice(0, 200)}`);
  }
  return res;
}
const ff = (args) =>
  execFileSync("ffmpeg", ["-hide_banner", "-y", ...args], {
    stdio: ["ignore", "ignore", "pipe"],
    maxBuffer: 64 << 20,
  });
const probeSeconds = (file) =>
  Number(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "csv=p=0",
        file,
      ],
      {
        encoding: "utf8",
      },
    ).trim(),
  );

/** [width, height] of an image file. */
function imageSize(file) {
  const out = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height",
      "-of",
      "csv=p=0:s=x",
      file,
    ],
    { encoding: "utf8" },
  ).trim();
  const [w, h] = out.split("x").map(Number);
  return [w || 1024, h || 1024];
}

/** Silence midpoints in the narration (paragraph pauses between scenes). */
function silences(file) {
  let log = "";
  try {
    execFileSync(
      "ffmpeg",
      [
        "-hide_banner",
        "-i",
        file,
        "-af",
        "silencedetect=noise=-35dB:d=0.3",
        "-f",
        "null",
        "-",
      ],
      {
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
  } catch (e) {
    log = String(e.stderr ?? "");
  }
  if (!log) {
    log = execFileSync(
      "sh",
      [
        "-c",
        `ffmpeg -hide_banner -i "${file}" -af silencedetect=noise=-35dB:d=0.3 -f null - 2>&1`,
      ],
      {
        encoding: "utf8",
      },
    );
  }
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) =>
    Number(m[1]),
  );
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) =>
    Number(m[1]),
  );
  return starts.map((s, i) => ({
    mid: (s + (ends[i] ?? s)) / 2,
    len: (ends[i] ?? s) - s,
  }));
}
/** Scene boundaries: nearest real pause to each text-proportional estimate. */
function sceneBounds(scenes, voiceSec, gaps) {
  const lengths = scenes.map((s) => [...s.narration].length);
  const total = lengths.reduce((a, b) => a + b, 0);
  const bounds = [0];
  let acc = 0;
  for (let i = 0; i < scenes.length - 1; i++) {
    acc += lengths[i];
    const guess = (acc / total) * voiceSec;
    const prev = bounds[bounds.length - 1];
    const near = gaps
      .filter((g) => g.mid > prev + 1 && Math.abs(g.mid - guess) < 3.5)
      .sort(
        (a, b) =>
          Math.abs(a.mid - guess) - Math.abs(b.mid - guess) || b.len - a.len,
      )[0];
    bounds.push(near ? near.mid : Math.max(guess, prev + 1));
  }
  bounds.push(voiceSec + 0.8);
  return bounds;
}
const assTime = (t) => {
  const cs = Math.max(0, Math.round(t * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
};
const assEscape = (s) =>
  s.replace(/\\/g, "＼").replace(/[{}]/g, "").replace(/\n/g, " ");
/** Wrap Korean text to ~maxChars per line at spaces. */
function wrap(text, maxChars) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    if (line && [...`${line} ${w}`].length > maxChars) {
      lines.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) lines.push(line);
  return lines.join("\\N");
}
const sentences = (text) =>
  text
    .split(/(?<=[.?!。…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
/** #RRGGBB → ASS &HBBGGRR& */
const assColor = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? "") ?? [null, "FFFFFF"];
  const v = m[1];
  return `&H${v.slice(4, 6)}${v.slice(2, 4)}${v.slice(0, 2)}&`;
};
function buildAss(job, bounds) {
  const yellow = assColor("#FACC15");
  const head = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,Noto Sans CJK KR,62,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,6,2,2,70,70,300,1
Style: Head,Noto Sans CJK KR,76,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,7,3,8,70,70,230,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const events = [];
  job.scenes.forEach((scene, i) => {
    const start = bounds[i];
    const end =
      i === job.scenes.length - 1 ? bounds[i + 1] - 0.3 : bounds[i + 1];
    // Headline (scene caption); hook keyword in yellow.
    let headline = wrap(assEscape(scene.caption), 13);
    if (job.hookKeyword && headline.includes(job.hookKeyword))
      headline = headline.replace(
        job.hookKeyword,
        `{\\c${yellow}}${job.hookKeyword}{\\c&HFFFFFF&}`,
      );
    events.push(
      `Dialogue: 1,${assTime(start)},${assTime(end)},Head,,0,0,0,,{\\fad(250,200)}${headline}`,
    );
    // Voice-paced subtitles: split the scene's narration by sentence, proportional to length.
    const parts = sentences(scene.narration).flatMap((s) =>
      s.length > 34 ? s.split(/(?<=,)\s+/) : [s],
    );
    const total = parts.reduce((a, p) => a + [...p].length, 0) || 1;
    let t = start + 0.1;
    const span = Math.max(0.5, end - start - 0.25);
    for (const p of parts) {
      const d = (span * [...p].length) / total;
      events.push(
        `Dialogue: 0,${assTime(t)},${assTime(t + d)},Sub,,0,0,0,,${wrap(assEscape(p), 17)}`,
      );
      t += d;
    }
  });
  return head + events.join("\n") + "\n";
}

/** Panel length for speech-bubble episodes: enough time to read the line. */
const panelSeconds = (text) =>
  Math.min(6, Math.max(3.6, 2.6 + [...text].length * 0.075));

/**
 * Instatoon episode: each panel image with its overlay (series/EP/time pills +
 * speech bubble, drawn by toon-overlay.py), gentle zoom, music bed.
 */
async function renderToon(job, dir) {
  if (!process.env.RENDER_LOCAL) {
    for (const s of job.scenes) {
      const res = await api(`/api/render-worker/asset/${s.imageAssetId}`);
      writeFileSync(
        join(dir, `scene-${s.no}.jpg`),
        Buffer.from(await res.arrayBuffer()),
      );
    }
    const m = await api(`/api/render-worker/asset/${job.music.assetId}`);
    writeFileSync(join(dir, "music.m4a"), Buffer.from(await m.arrayBuffer()));
  }
  writeFileSync(
    join(dir, "overlay.json"),
    JSON.stringify({
      brand: job.brand.name,
      episode: job.episode,
      hook: job.hookKeyword,
      scenes: job.scenes.map((s) => ({
        no: s.no,
        badge: s.badge ?? "",
        caption: s.caption,
      })),
    }),
  );
  execFileSync("python3", [
    join(HERE, "toon-overlay.py"),
    join(dir, "overlay.json"),
    dir,
  ]);
  const list = [];
  let total = 0;
  job.scenes.forEach((s, i) => {
    const sec = panelSeconds(s.caption);
    total += sec;
    const frames = Math.round(sec * FPS);
    const [iw, ih] = imageSize(join(dir, `scene-${s.no}.jpg`));
    const portrait = iw / ih < 0.75;
    const clip = join(dir, `clip-${s.no}.mp4`);
    const base = [
      ...(portrait
        ? [
            "scale=2160:3840:force_original_aspect_ratio=increase:flags=lanczos",
            "crop=2160:3840",
          ]
        : ["scale=-2:3840:flags=lanczos", "crop=2160:3840:(iw-2160)/2:0"]),
      `zoompan=z='1.0+0.05*on/${frames}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)*${i % 2 ? 0.35 : 0.6}':d=1:s=${W}x${H}:fps=${FPS}`,
    ].join(",");
    ff([
      "-loop",
      "1",
      "-i",
      join(dir, `scene-${s.no}.jpg`),
      "-loop",
      "1",
      "-i",
      join(dir, `overlay-${s.no}.png`),
      "-filter_complex",
      `[0:v]${base}[bg];[1:v]format=rgba,fade=in:st=0.12:d=0.25:alpha=1[ov];[bg][ov]overlay=0:0:shortest=1,format=yuv420p`,
      "-frames:v",
      String(frames),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "16",
      clip,
    ]);
    list.push(`file '${clip}'`);
  });
  total += 0.6;
  writeFileSync(join(dir, "list.txt"), list.join("\n"));
  const out = join(dir, "final.mp4");
  ff([
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    join(dir, "list.txt"),
    "-stream_loop",
    "-1",
    "-i",
    join(dir, "music.m4a"),
    "-filter_complex",
    `[0:v]tpad=stop_mode=clone:stop_duration=0.6,fade=t=out:st=${(total - 0.5).toFixed(2)}:d=0.5[v];[1:a]atrim=0:${total.toFixed(2)},afade=t=in:d=0.4,afade=t=out:st=${(total - 1.2).toFixed(2)}:d=1.2[a]`,
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "20",
    "-profile:v",
    "high",
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(FPS),
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-ar",
    "48000",
    "-movflags",
    "+faststart",
    "-t",
    total.toFixed(2),
    out,
  ]);
  const cover = join(dir, "cover.jpg");
  ff(["-ss", "1.0", "-i", out, "-frames:v", "1", "-q:v", "3", cover]);
  return { out, cover, durationMs: Math.round(probeSeconds(out) * 1000) };
}

async function renderJob(job, dir) {
  if (job.format === "toon") return renderToon(job, dir);
  // Inputs (RENDER_LOCAL: files already staged in dir, for offline testing)
  if (!process.env.RENDER_LOCAL)
    for (const s of job.scenes) {
      const res = await api(`/api/render-worker/asset/${s.imageAssetId}`);
      writeFileSync(
        join(dir, `scene-${s.no}.jpg`),
        Buffer.from(await res.arrayBuffer()),
      );
    }
  const voice = join(dir, "voice.wav");
  if (!process.env.RENDER_LOCAL) {
    const voiceRes = await api(`/api/render-worker/asset/${job.voice.assetId}`);
    writeFileSync(voice, Buffer.from(await voiceRes.arrayBuffer()));
  }
  const voiceSec = probeSeconds(voice);
  const bounds = sceneBounds(job.scenes, voiceSec, silences(voice));

  // Scene clips: upscale, crop 9:16, slow zoom with alternating drift.
  const list = [];
  job.scenes.forEach((s, i) => {
    const frames = Math.max(FPS, Math.round((bounds[i + 1] - bounds[i]) * FPS));
    const dir1 = i % 2 === 0 ? 1 : -1;
    const clip = join(dir, `clip-${s.no}.mp4`);
    // Square/landscape AI images: fill the height and pan across; portrait
    // uploads (ChatGPT drawings, phone photos): cover-crop to 9:16.
    const [iw, ih] = imageSize(join(dir, `scene-${s.no}.jpg`));
    const portrait = iw / ih < 0.75;
    const frac = i % 3 === 0 ? 0.5 : i % 3 === 1 ? 0.33 : 0.67;
    const vf = [
      ...(portrait
        ? [
            "scale=2160:3840:force_original_aspect_ratio=increase:flags=lanczos",
            "crop=2160:3840",
          ]
        : [
            "scale=-2:3840:flags=lanczos",
            `crop=2160:3840:(iw-2160)*${frac}:0`,
          ]),
      `zoompan=z='1.0+0.10*on/${frames}':x='(iw-iw/zoom)*(0.5+${dir1}*0.35*(on/${frames}-0.5))':y='(ih-ih/zoom)/2':d=1:s=${W}x${H}:fps=${FPS}`,
      "format=yuv420p",
    ].join(",");
    ff([
      "-loop",
      "1",
      "-i",
      join(dir, `scene-${s.no}.jpg`),
      "-vf",
      vf,
      "-frames:v",
      String(frames),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "16",
      clip,
    ]);
    list.push(`file '${clip}'`);
  });
  writeFileSync(join(dir, "list.txt"), list.join("\n"));
  writeFileSync(join(dir, "subs.ass"), buildAss(job, bounds));

  const out = join(dir, "final.mp4");
  const total = bounds[bounds.length - 1];
  ff([
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    join(dir, "list.txt"),
    "-i",
    voice,
    "-filter_complex",
    `[0:v]ass=${join(dir, "subs.ass")},fade=t=out:st=${(total - 0.5).toFixed(2)}:d=0.5[v];[1:a]apad,atrim=0:${total.toFixed(2)},afade=t=out:st=${(total - 0.6).toFixed(2)}:d=0.6[a]`,
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-preset",
    "medium",
    "-crf",
    "20",
    "-profile:v",
    "high",
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(FPS),
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-ar",
    "48000",
    "-movflags",
    "+faststart",
    "-t",
    total.toFixed(2),
    out,
  ]);
  const cover = join(dir, "cover.jpg");
  ff(["-ss", "1.2", "-i", out, "-frames:v", "1", "-q:v", "3", cover]);
  return { out, cover, durationMs: Math.round(probeSeconds(out) * 1000) };
}

async function upload(job, kind, file, extra = {}) {
  const qs = new URLSearchParams({
    job: job.jobId,
    render: job.renderId,
    content: job.contentId,
    kind,
    ...extra,
  });
  const body = readFileSync(file);
  await api(`/api/render-worker/complete?${qs}`, {
    method: "PUT",
    headers: {
      "Content-Type": kind === "video" ? "video/mp4" : "image/jpeg",
      "Content-Length": String(body.length),
    },
    body,
  });
}

async function main() {
  if (process.env.RENDER_LOCAL) {
    const dir = process.env.RENDER_LOCAL;
    const job = JSON.parse(readFileSync(join(dir, "job.json"), "utf8"));
    const t = Date.now();
    const r = await renderJob(job, dir);
    console.log(
      `local ${r.out} ${r.durationMs}ms in ${((Date.now() - t) / 1000).toFixed(0)}s`,
    );
    return;
  }
  if (process.argv.includes("--probe")) {
    const { pending } = await (
      await api("/api/render-worker/pending", { method: "POST" })
    ).json();
    console.log(`pending=${pending}`);
    if (process.env.GITHUB_OUTPUT)
      writeFileSync(process.env.GITHUB_OUTPUT, `pending=${pending}\n`, {
        flag: "a",
      });
    return;
  }
  for (let n = 0; n < 4; n++) {
    const { job } = await (
      await api("/api/render-worker/claim", { method: "POST" })
    ).json();
    if (!job) break;
    console.log(
      `render ${job.renderId}: ${job.scenes.length} scenes (attempt ${job.attempt})`,
    );
    const dir = mkdtempSync(join(tmpdir(), "render-"));
    try {
      const result = await renderJob(job, dir);
      await upload(job, "cover", result.cover);
      await upload(job, "video", result.out, {
        durationMs: String(result.durationMs),
        width: String(W),
        height: String(H),
      });
      console.log(
        `done ${job.renderId}: ${(result.durationMs / 1000).toFixed(1)}s, ${(statSync(result.out).size / 1e6).toFixed(1)}MB`,
      );
    } catch (error) {
      console.error(
        `failed ${job.renderId}:`,
        String(error?.stderr ?? error).slice(-2000),
      );
      const code = String(error?.message ?? "").startsWith("API_")
        ? "RENDER_UPLOAD_FAILED"
        : "RENDER_FFMPEG_FAILED";
      await api("/api/render-worker/fail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId: job.jobId,
          renderId: job.renderId,
          code,
        }),
      }).catch((e) => console.error("fail report failed", String(e)));
    }
  }
}
main().catch((error) => {
  console.error(String(error));
  process.exit(1);
});
