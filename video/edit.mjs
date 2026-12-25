// Cuts the recording to the narration and adds captions.
//
//   node video/edit.mjs <recording folder> <voice folder> <video.mp4>
//
// Writes the video, and the same captions as an .srt file beside it.
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const [RECORDING, VOICE, VIDEO] = process.argv.slice(2);
const json = async file => JSON.parse(await readFile(file, "utf8"));
const cuts = await json(path.join(RECORDING, "cuts.json"));
const lengths = await json(path.join(VOICE, "lengths.json"));
const script = await json(new URL("script.json", import.meta.url));
const words = Object.fromEntries(script.map(line => [line.id, line.say]));

const filters = [];
const labels = [];
const captions = [];
const starts = [];
let time = 0;
let count = 0;
for (const { id, pieces } of cuts) {
  starts.push([id, time]);
  // Captions share the narration's time by their length.
  const lines = captionLines(words[id]);
  const letters = lines.reduce((sum, line) => sum + line.length, 0);
  let at = time;
  for (const line of lines) {
    const end = at + lengths[id] * line.length / letters;
    captions.push({ from: at, to: end, text: line });
    at = end;
  }
  for (const piece of pieces.filter(entry => entry.to - entry.from > 0.04)) {
    filters.push(`[0:v]trim=${piece.from.toFixed(3)}:${piece.to.toFixed(3)},setpts=(PTS-STARTPTS)/${piece.speed},fps=30[v${count}]`);
    labels.push(`[v${count++}]`);
    const length = (piece.to - piece.from) / piece.speed;
    if (piece.speed > 1) captions.push({ from: time, to: time + length, text: `Played ${piece.speed}× faster`, note: true });
    time += length;
  }
}

/** Split a line of narration into captions of at most about 95 characters. */
function captionLines(text) {
  const parts = text.match(/[^.:]+[.:]+(?=\s|$)|[^.:]+$/g).map(part => part.trim());
  const lines = [];
  for (const part of parts) {
    if (lines.length && lines.at(-1).length + part.length < 95) lines[lines.length - 1] += ` ${part}`;
    else lines.push(part);
  }
  return lines;
}

const two = value => String(Math.floor(value)).padStart(2, "0");
const assTime = value => `${Math.floor(value / 3600)}:${two(value / 60 % 60)}:${two(value % 60)}.${two(value * 100 % 100)}`;
const srtTime = value => `${two(value / 3600)}:${two(value / 60 % 60)}:${two(value % 60)},${String(Math.floor(value * 1000 % 1000)).padStart(3, "0")}`;
await writeFile(path.join(RECORDING, "captions.ass"), `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV
Style: Say,Open Sans,36,&H00FFFFFF,&H00000000,&H00000000,0,1,0,0,5,60,60,0
Style: Note,Open Sans,28,&H00342222,&H0060D0FF,&H0060D0FF,1,3,8,0,9,60,30,20

[Events]
Format: Layer, Start, End, Style, Text
${captions.map(({ from, to, text, note }) => `Dialogue: 0,${assTime(from)},${assTime(to)},${note ? "Note" : "Say"},${note ? "" : "{\\pos(960,1030)}"}${text}`).join("\n")}
`);
await writeFile(VIDEO.replace(/\.mp4$/, ".srt"), captions.filter(caption => !caption.note).map((caption, i) => `${i + 1}\n${srtTime(caption.from)} --> ${srtTime(caption.to)}\n${caption.text}\n`).join("\n"));

filters.push(`${labels.join("")}concat=n=${count}:v=1:a=0,drawbox=0:980:1920:100:color=0x15232b:t=fill,ass=${path.join(RECORDING, "captions.ass")},format=yuv420p[video]`);
starts.forEach(([, start], i) => filters.push(`[${i + 1}:a]aresample=48000,adelay=${Math.round(start * 1000 + 120)}:all=1[a${i}]`));
filters.push(`${starts.map((_, i) => `[a${i}]`).join("")}amix=inputs=${starts.length}:normalize=0,apad[audio]`);
execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", path.join(RECORDING, "raw.mkv"),
  ...starts.flatMap(([id]) => ["-i", path.join(VOICE, `${id}.flac`)]),
  "-filter_complex", filters.join(";"), "-map", "[video]", "-map", "[audio]", "-t", time.toFixed(2),
  "-c:v", "libx264", "-preset", "slow", "-crf", "19", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", VIDEO], { stdio: "inherit" });
console.log(`${VIDEO}: ${time.toFixed(1)} seconds`);
if (time >= 119) throw new Error("The video must stay under two minutes.");
