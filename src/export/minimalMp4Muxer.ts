/**
 * Compact, zero-dependency ISO-BMFF (.mp4) video muxer for WebCodecs H.264 (`avc1`) encoded chunks.
 * Produces a standards-compliant `ftyp` + `mdat` + `moov` MP4 file playable in Chrome, Safari,
 * Firefox, QuickTime, VLC, PowerPoint, and mobile devices with zero backend or npm dependencies.
 */

export interface MuxedSample {
  data: Uint8Array;
  durationTicks: number;
  isKey: boolean;
}

const MAX_U32 = 0xffffffff;
function checkSize(n: number): void {
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_U32) throw new RangeError("MP4 exceeds 32-bit size or duration limit");
}

function u32(n: number): Uint8Array {
  checkSize(n);
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, false);
  return b;
}

function u16(n: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n & 0xffff, false);
  return b;
}

function strBytes(s: string): Uint8Array {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  checkSize(total);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function box(type: string, ...payloads: Uint8Array[]): Uint8Array {
  checkSize(payloads.reduce((sum, p) => sum + p.byteLength, 8));
  const body = concatBytes(payloads);
  return concatBytes([u32(8 + body.byteLength), strBytes(type), body]);
}

function fullBox(type: string, version: number, flags: number, ...payloads: Uint8Array[]): Uint8Array {
  const vf = new Uint8Array([version & 0xff, (flags >>> 16) & 0xff, (flags >>> 8) & 0xff, flags & 0xff]);
  return box(type, vf, ...payloads);
}

export class MinimalMp4Muxer {
  private readonly width: number;
  private readonly height: number;
  private readonly timescale: number;
  private readonly samples: MuxedSample[] = [];
  private duration = 0;
  private payloadBytes = 0;
  private avcC: Uint8Array | null = null;

  constructor(opts: { width: number; height: number; timescale?: number }) {
    this.width = opts.width;
    this.height = opts.height;
    this.timescale = opts.timescale ?? 90000;
    checkSize(this.timescale);
    if (!this.timescale || ![this.width, this.height].every(n => Number.isInteger(n) && n > 0 && n <= 65535))
      throw new RangeError("Invalid MP4 dimensions or timescale");
  }

  setDecoderDescription(desc: AllowSharedBufferSource): void {
    const view = ArrayBuffer.isView(desc)
      ? new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength)
      : new Uint8Array(desc);
    // AVCDecoderConfigurationRecord must contain complete SPS and PPS arrays.
    if (view.length < 7 || view[0] !== 1) throw new Error("Invalid avcC header");
    let pos = 6;
    for (const type of [7, 8]) {
      const count = type === 7 ? view[5] & 31 : view[pos++];
      if (!count) throw new Error("Missing avcC parameter set");
      for (let i = 0; i < count; i++) {
        const size = view[pos] * 256 + view[pos + 1];
        pos += 2;
        if (!size || pos + size > view.length || (view[pos] & 31) !== type) throw new Error("Invalid avcC parameter set");
        pos += size;
      }
    }
    if (this.avcC && (view.length !== this.avcC.length || view.some((v, i) => v !== this.avcC![i])))
      throw new Error("Changing AVC configuration within a single track is unsupported");
    this.avcC = new Uint8Array(view);
  }

  addSample(data: Uint8Array, durationSec: number, isKey: boolean): void {
    const ticks = Math.max(1, Math.round(durationSec * this.timescale));
    if (!Number.isFinite(durationSec) || durationSec <= 0 || !data.byteLength) throw new RangeError("Invalid MP4 sample");
    checkSize(this.duration + ticks);
    checkSize(8 + this.payloadBytes + data.byteLength);
    this.samples.push({ data: new Uint8Array(data), durationTicks: ticks, isKey });
    this.duration += ticks;
    this.payloadBytes += data.byteLength;
  }

  get sampleCount(): number {
    return this.samples.length;
  }

  finalize(): Uint8Array {
    if (!this.avcC || !this.samples.length) throw new Error("MP4 requires samples and an avcC decoder description");
    const ftyp = box("ftyp", strBytes("isom"), u32(512), strBytes("isom"), strBytes("iso2"), strBytes("avc1"), strBytes("mp41"));
    const mdatPayload = concatBytes(this.samples.map((s) => s.data));
    const mdat = box("mdat", mdatPayload);
    const firstChunkOffset = ftyp.byteLength + 8; // right after mdat 8-byte header

    const totalDuration = this.duration;

    // Identity 3x3 fixed-point matrix
    const matrix = concatBytes([u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)]);

    const mvhd = fullBox("mvhd", 0, 0,
      u32(0), u32(0), u32(this.timescale), u32(totalDuration),
      u32(0x00010000), u16(0x0100), new Uint8Array(10),
      matrix, new Uint8Array(24), u32(2),
    );

    const tkhd = fullBox("tkhd", 0, 3,
      u32(0), u32(0), u32(1), u32(0), u32(totalDuration),
      new Uint8Array(8), u16(0), u16(0), u16(0), u16(0),
      matrix, u32(this.width * 65536), u32(this.height * 65536),
    );

    const mdhd = fullBox("mdhd", 0, 0, u32(0), u32(0), u32(this.timescale), u32(totalDuration), u16(0x55c4), u16(0));
    const hdlr = fullBox("hdlr", 0, 0, u32(0), strBytes("vide"), new Uint8Array(12), strBytes("VideoHandler\0"));
    const vmhd = fullBox("vmhd", 0, 1, new Uint8Array(8));
    const urlBox = fullBox("url ", 0, 1);
    const dref = fullBox("dref", 0, 0, u32(1), urlBox);
    const dinf = box("dinf", dref);

    const avcCBox = box("avcC", this.avcC);
    const avc1 = box("avc1",
      new Uint8Array(6), u16(1), new Uint8Array(16),
      u16(this.width), u16(this.height),
      u32(0x00480000), u32(0x00480000), u32(0), u16(1),
      new Uint8Array(32), u16(0x0018), u16(0xffff),
      avcCBox,
    );
    const stsd = fullBox("stsd", 0, 0, u32(1), avc1);

    // stts (run-length encoded sample durations)
    const sttsRuns: { count: number; delta: number }[] = [];
    for (const s of this.samples) {
      const last = sttsRuns[sttsRuns.length - 1];
      if (last && last.delta === s.durationTicks) last.count++;
      else sttsRuns.push({ count: 1, delta: s.durationTicks });
    }
    const stts = fullBox("stts", 0, 0, u32(sttsRuns.length), concatBytes(sttsRuns.flatMap((r) => [u32(r.count), u32(r.delta)])));

    // stss (sync / keyframe sample 1-based indices)
    const keyIndices: number[] = [];
    this.samples.forEach((s, idx) => { if (s.isKey) keyIndices.push(idx + 1); });
    const stss = fullBox("stss", 0, 0, u32(keyIndices.length), concatBytes(keyIndices.map(u32)));

    // stsc (single contiguous chunk holding all samples)
    const stsc = fullBox("stsc", 0, 0, u32(1), u32(1), u32(this.samples.length), u32(1));
    // stsz (per-sample byte lengths)
    const stsz = fullBox("stsz", 0, 0, u32(0), u32(this.samples.length), concatBytes(this.samples.map((s) => u32(s.data.byteLength))));
    // stco (single chunk offset pointing to start of mdat payload)
    const stco = fullBox("stco", 0, 0, u32(1), u32(firstChunkOffset));

    const stbl = box("stbl", stsd, stts, stss, stsc, stsz, stco);
    const minf = box("minf", vmhd, dinf, stbl);
    const mdia = box("mdia", mdhd, hdlr, minf);
    const trak = box("trak", tkhd, mdia);
    const moov = box("moov", mvhd, trak);

    return concatBytes([ftyp, mdat, moov]);
  }
}
