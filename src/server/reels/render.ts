import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { StudioError } from "../errors";
import { privateFile } from "./files";
import { type Reel, reelSchema } from "./manifest";

const exec = promisify(execFile);
export async function mediaCommand(
  binary: string,
  args: string[],
  cwd?: string,
) {
  try {
    return (
      await exec(binary, args, {
        cwd,
        timeout: 300_000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      })
    ).stdout;
  } catch {
    throw new StudioError(
      binary === "ffprobe" ? "MEDIA_PROBE_FAILED" : "MEDIA_RENDER_FAILED",
    );
  }
}
export async function sha256(path: string) {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(path)) h.update(chunk);
  return h.digest("hex");
}
export async function probe(path: string) {
  return JSON.parse(
    await mediaCommand("ffprobe", [
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-show_streams",
      "-show_format",
      "-of",
      "json",
      path,
    ]),
  ) as {
    streams: {
      codec_type: string;
      codec_name: string;
      width?: number;
      height?: number;
      duration?: string;
      pix_fmt?: string;
    }[];
    format: { duration: string };
  };
}
function stamp(ms: number) {
  const cs = Math.round(ms / 10);
  return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, "0")}:${String(Math.floor(cs / 100) % 60).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}
export function subtitles(m: Reel) {
  const header = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Noto Sans CJK KR,54,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,0,2,90,90,340,1\nStyle: Brand,Noto Sans CJK KR,42,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,0,8,90,90,180,1\nStyle: Title,Noto Sans CJK KR,64,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,3,0,8,90,90,300,1\nStyle: Ad,Noto Sans CJK KR,30,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,0,2,90,90,220,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  const cue = (start: number, end: number, style: string, text: string) =>
    `Dialogue: 0,${stamp(start)},${stamp(end)},${style},,0,0,0,,${text}\n`;
  return (
    header +
    cue(0, m.timeline.durationMs, "Brand", m.brand) +
    cue(0, Math.min(3000, m.timeline.durationMs), "Title", m.title) +
    cue(0, m.timeline.durationMs, "Ad", m.disclosure) +
    m.timeline.captions
      .map((c) => cue(c.startMs, c.endMs, "Default", c.text))
      .join("")
  );
}
/** Trusted operator CLI only. Inputs are local, bounded, hashed and snapshotted before FFmpeg. */
export async function renderReel(
  input: unknown,
  inputRoot: string,
  outputRoot: string,
) {
  const m = reelSchema.parse(input);
  const id = createHash("sha256").update(JSON.stringify(m)).digest("hex");
  const dir = join(outputRoot, m.workspaceId, m.channelId, id);
  await mkdir(join(outputRoot, m.workspaceId, m.channelId), {
    recursive: true,
    mode: 0o700,
  });
  try {
    await mkdir(dir, { mode: 0o700 });
  } catch {
    throw new StudioError("RENDER_EXISTS_OR_IN_PROGRESS");
  }
  try {
    const files = [
      m.source.file,
      m.narration.file,
      m.source.rights.evidence,
      m.narration.rights.evidence,
      ...(m.source.match ? [m.source.match.evidence] : []),
    ];
    const names = [
      "source.media",
      "voice.media",
      "source-rights",
      "voice-rights",
      ...(m.source.match ? ["product-match"] : []),
    ];
    for (let i = 0; i < files.length; i++) {
      const path = await privateFile(inputRoot, files[i].path);
      if ((await stat(path)).size > 512 * 1024 * 1024)
        throw new StudioError("MEDIA_TOO_LARGE");
      const dest = join(dir, names[i]);
      await copyFile(path, dest);
      if ((await sha256(dest)) !== files[i].sha256)
        throw new StudioError("INPUT_HASH_MISMATCH");
    }
    const source = await probe(join(dir, "source.media"));
    const voice = await probe(join(dir, "voice.media"));
    const duration = m.timeline.durationMs / 1000;
    if (
      !source.streams.some((s) => s.codec_type === "video") ||
      !voice.streams.some((s) => s.codec_type === "audio")
    )
      throw new StudioError("MEDIA_STREAM_MISSING");
    if (
      m.timeline.clips.some(
        (c) => c.outMs > Number(source.format.duration) * 1000 + 34,
      )
    )
      throw new StudioError("SOURCE_TOO_SHORT");
    if (
      !Number.isFinite(Number(voice.format.duration)) ||
      Math.abs(Number(voice.format.duration) - duration) > 0.25
    )
      throw new StudioError("NARRATION_TIMING_MISMATCH");
    await writeFile(join(dir, "captions.ass"), subtitles(m));
    const cuts = m.timeline.clips.map(
      (c, i) =>
        `[0:v]trim=start=${c.inMs / 1000}:end=${c.outMs / 1000},setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${i}]`,
    );
    const filter = `${cuts.join(";")};${cuts.map((_, i) => `[v${i}]`).join("")}concat=n=${cuts.length}:v=1:a=0,ass=captions.ass[v];[1:a]apad,atrim=duration=${duration},asetpts=PTS-STARTPTS[a]`;
    await mediaCommand(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "file,pipe",
        "-i",
        "source.media",
        "-protocol_whitelist",
        "file,pipe",
        "-i",
        "voice.media",
        "-filter_complex",
        filter,
        "-map",
        "[v]",
        "-map",
        "[a]",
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
        "-b:a",
        "192k",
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
          s.height === 1920 &&
          s.pix_fmt === "yuv420p",
      ) ||
      !qc.streams.some(
        (s) => s.codec_type === "audio" && s.codec_name === "aac",
      ) ||
      !Number.isFinite(Number(qc.format.duration)) ||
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
    const receipt = {
      id,
      workspaceId: m.workspaceId,
      channelId: m.channelId,
      title: m.title,
      status: "rendered",
      sha256: await sha256(join(dir, "video.mp4")),
      durationMs: m.timeline.durationMs,
      createdAt: new Date().toISOString(),
      qc,
      humanReview: "pending",
      publication: {
        status: "blocked",
        reasons: [
          "HUMAN_QC_REQUIRED",
          "APPROVAL_REQUIRED",
          "LIVE_PUBLISHER_NOT_IMPLEMENTED",
        ],
      },
    };
    await writeFile(join(dir, "manifest.json"), JSON.stringify(m, null, 2), {
      mode: 0o600,
    });
    await writeFile(
      join(dir, "receipt.json"),
      JSON.stringify(receipt, null, 2),
      { mode: 0o600 },
    );
    return receipt;
  } catch (error) {
    await rm(join(dir, "pending.mp4"), { force: true });
    await writeFile(
      join(dir, "failure.json"),
      JSON.stringify({
        status: "failed",
        code: error instanceof StudioError ? error.code : "RENDER_FAILED",
      }),
      { mode: 0o600 },
    );
    throw error;
  }
}
