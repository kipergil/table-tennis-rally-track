import { createFile, DataStream, MP4BoxBuffer, type ISOFile, type Sample } from 'mp4box';
import { FrameAnalyzer } from './frameAnalyzer';
import type { AnalyzeOptions, AnalyzeResult } from './videoAnalysis';

export function webCodecsAvailable(): boolean {
  return typeof VideoDecoder !== 'undefined' && typeof EncodedVideoChunk !== 'undefined';
}

export class UnsupportedForWebCodecs extends Error {}

/** MP4/MOV files start with an `ftyp` box. */
async function looksLikeMp4(blob: Blob): Promise<boolean> {
  if (blob.size < 12) return false;
  const h = new Uint8Array(await blob.slice(4, 8).arrayBuffer());
  return String.fromCharCode(...h) === 'ftyp';
}

function codecDescription(file: ISOFile, trackId: number): Uint8Array | undefined {
  const trak = file.getTrackById(trackId);
  const entries = trak.mdia?.minf?.stbl?.stsd?.entries ?? [];
  for (const entry of entries as unknown as Record<string, { write: (s: DataStream) => void } | undefined>[]) {
    const box = entry.avcC ?? entry.hvcC;
    if (box) {
      const ds = new DataStream(undefined, 0, 1 /* BIG_ENDIAN */);
      box.write(ds);
      return new Uint8Array(ds.buffer as ArrayBuffer, 8); // strip the 8-byte box header
    }
  }
  return undefined;
}

/**
 * WebCodecs path: demux MP4/MOV with mp4box.js and decode sequentially with VideoDecoder.
 * Every frame is delivered in presentation order with its true timestamp, much faster than
 * real time on most devices and independent of display refresh or decoder frame dropping.
 * Throws UnsupportedForWebCodecs if the container/codec cannot be handled (caller falls back).
 */
export async function analyzeWithWebCodecs(opts: AnalyzeOptions, blob: Blob): Promise<AnalyzeResult> {
  if (!webCodecsAvailable()) throw new UnsupportedForWebCodecs('WebCodecs not available');
  if (!(await looksLikeMp4(blob))) throw new UnsupportedForWebCodecs('Not an MP4/MOV file');

  const file = createFile();
  let trackId = -1;
  let codec = '';
  let width = 0;
  let height = 0;
  let timescale = 1;
  let ready: (() => void) | null = null;
  const readyP = new Promise<void>((r) => (ready = r));
  file.onError = (_m: string, e?: string) => { throw new UnsupportedForWebCodecs(e ?? 'mp4 parse error'); };
  file.onReady = (info) => {
    const t = info.videoTracks?.[0] ?? info.tracks.find((x) => x.video);
    if (t) {
      trackId = t.id;
      codec = t.codec;
      width = t.video?.width ?? t.track_width;
      height = t.video?.height ?? t.track_height;
      timescale = t.timescale;
    }
    ready?.();
  };
  // Feed data until the metadata (moov) is parsed. appendBuffer returns the next offset mp4box
  // wants, so for files with moov at the end it jumps over the (huge) mdat instead of reading it.
  let isReady = false;
  void readyP.then(() => { isReady = true; });
  let next = 0;
  for (let guard = 0; !isReady && next < blob.size && guard < 64; guard++) {
    const end = Math.min(next + 1024 * 1024, blob.size);
    const buf = await blob.slice(next, end).arrayBuffer();
    const wanted = file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buf, next));
    await Promise.resolve();
    next = wanted > next ? wanted : end;
  }
  if (!isReady) throw new UnsupportedForWebCodecs('Could not read the MP4 metadata');
  if (trackId < 0) throw new UnsupportedForWebCodecs('No video track');

  const description = codecDescription(file, trackId);
  const config: VideoDecoderConfig = { codec, codedWidth: width, codedHeight: height, ...(description ? { description } : {}) };
  const support = await VideoDecoder.isConfigSupported(config);
  if (!support.supported) throw new UnsupportedForWebCodecs(`Codec ${codec} is not decodable by this browser`);

  const cal = opts.calibration;
  const analyzer = new FrameAnalyzer(cal, { analysisWidth: opts.analysisWidth ?? 960, dropWhenBusy: false });
  if (opts.seedTrack) analyzer.track.push(...opts.seedTrack);
  const startAt = opts.startAt ?? 0;
  const endAt = opts.endAt ?? Infinity;
  const wallStart = performance.now();
  let frames = 0;
  let lastT = startAt;
  let inFlight = 0;
  let lastPartial = 0;
  let chain: Promise<void> = Promise.resolve();
  let fatal: Error | null = null;

  const decoder = new VideoDecoder({
    output: (frame) => {
      const t = frame.timestamp / 1e6;
      const resumed = (opts.seedTrack?.length ?? 0) > 0;
      if (t < startAt - 1e-4 || (resumed && t <= startAt + 1e-6) || t >= endAt || opts.signal?.aborted) {
        frame.close();
        return;
      }
      inFlight++;
      chain = chain.then(async () => {
        try {
          await analyzer.push(frame, t);
          await analyzer.waitBacklog(3);
        } finally {
          frame.close();
          inFlight--;
        }
        frames++;
        lastT = t;
        const now = performance.now();
        if (now - lastPartial > 1000) {
          lastPartial = now;
          const elapsed = (now - wallStart) / 1000;
          const rate = (t - startAt) / Math.max(elapsed, 1e-3);
          const dur = Number.isFinite(endAt) ? endAt : file.getInfo().duration / file.getInfo().timescale;
          opts.onProgress?.({ t, duration: dur, framesPerSec: frames / Math.max(elapsed, 1e-3), etaSec: rate > 0 ? (dur - t) / rate : 0, skippedFrames: 0 });
          opts.onPartial?.([...analyzer.track], t);
        }
      });
    },
    error: (e) => { fatal = new Error(`Video decoder error: ${e.message}`); },
  });
  decoder.configure(config);

  // samples arrive from mp4box as data is fed; decode them in order
  const queue: Sample[] = [];
  file.onSamples = (_id, _user, samples) => { queue.push(...samples); };
  file.setExtractionOptions(trackId, null, { nbSamples: 60 });
  const firstOffset = file.seek(0, true).offset;
  file.start();

  const drain = async () => {
    while (queue.length) {
      if (opts.signal?.aborted || fatal) return;
      while ((decoder.decodeQueueSize > 8 || inFlight > 4) && !opts.signal?.aborted && !fatal) await new Promise((r) => setTimeout(r, 4));
      const s = queue.shift()!;
      if (!s.data) continue;
      decoder.decode(
        new EncodedVideoChunk({
          type: s.is_sync ? 'key' : 'delta',
          timestamp: Math.round((s.cts * 1e6) / timescale),
          duration: Math.round((s.duration * 1e6) / timescale),
          data: s.data,
        }),
      );
    }
  };

  const CHUNK = 4 * 1024 * 1024;
  let pos = firstOffset;
  while (pos < blob.size && !opts.signal?.aborted && !fatal) {
    const end = Math.min(pos + CHUNK, blob.size);
    const buf = await blob.slice(pos, end).arrayBuffer();
    file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buf, pos));
    pos = end;
    await drain();
  }
  file.flush();
  await drain();
  if (!opts.signal?.aborted && !fatal) await decoder.flush();
  await chain;
  if (decoder.state !== 'closed') decoder.close();
  await analyzer.flush();
  const track = [...analyzer.track];
  const completed = !opts.signal?.aborted && !fatal;
  analyzer.dispose();
  if (fatal) throw fatal;
  console.info(`[analysis] mode=webcodecs codec=${codec} frames=${frames} points=${track.length} in ${((performance.now() - wallStart) / 1000).toFixed(1)}s`);
  opts.onProgress?.({ t: lastT, duration: lastT, framesPerSec: 0, etaSec: 0, skippedFrames: 0 });
  opts.onPartial?.(track, lastT);
  return { track, processedUntil: completed ? (Number.isFinite(endAt) ? endAt : lastT) : lastT, completed, skippedFrames: 0, frames };
}
