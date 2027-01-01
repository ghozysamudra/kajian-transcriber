import { ALL_FORMATS, BlobSource, Input, type InputAudioTrack, type InputVideoTrack, type VideoSample, VideoSampleSink } from "mediabunny";

// The pictures and the sound of a video that was added to a recording, as they are needed to save it.

const openFile = (file: Blob) => new Input({ source: new BlobSource(file), formats: ALL_FORMATS });

/** How long a video is, and whether it can be heard; null: this browser can't save it. */
export async function probe(file: Blob): Promise<{ duration: number; sound: boolean } | null> {
  using input = openFile(file);
  const track = (await input.canRead()) ? await input.getPrimaryVideoTrack().catch(() => null) : null;
  // Without WebCodecs no video can be saved here at all, but it's seen in the preview.
  if (!track || (typeof VideoDecoder !== "undefined" && !(await track.canDecode()))) return null;
  const sound = await input.getPrimaryAudioTrack().catch(() => null);
  const duration = (await track.computeDuration()) - (await track.getFirstTimestamp());
  return { duration, sound: sound !== null && (typeof AudioDecoder === "undefined" || (await sound.canDecode())) };
}

/** What is heard in a file, as long as that is open. */
export interface Sound extends Disposable {
  track: InputAudioTrack;
  /** When its first picture is seen in the file: all times of a video are counted from there (s). */
  first: number;
}

/** What is heard with a video; null: nothing. */
export async function soundIn(file: Blob): Promise<Sound | null> {
  const input = openFile(file);
  try {
    const track = await input.getPrimaryAudioTrack().catch(() => null);
    const pictures = await input.getPrimaryVideoTrack();
    if (track) return { track, first: pictures ? await pictures.getFirstTimestamp() : 0, [Symbol.dispose]: () => input.dispose() };
  } catch (error) {
    input.dispose();
    throw error;
  }
  input.dispose();
  return null;
}

/** Some files round their times to thousandths (s). */
const ROUNDING = 2e-3;
/** What is this much further on is found sooner from there than through all that comes before it (s). */
const FAR = 2;

/** Gives the picture that is seen at a time of a video. Times that go on are fast; going back, or far on, starts anew. */
export class Footage implements Disposable {
  private readonly input: Input;
  private readonly sink: VideoSampleSink;
  /** When its first picture is seen in the file (s). */
  private readonly first: number;
  /** Pictures a second. */
  readonly rate: number;
  private run: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private shown: VideoSample | null = null;
  private next: VideoSample | null = null;
  private at = Infinity;

  private constructor(input: Input, sink: VideoSampleSink, first: number, rate: number) {
    this.input = input;
    this.sink = sink;
    this.first = first;
    this.rate = rate;
  }

  static async open(file: Blob): Promise<Footage> {
    const input = openFile(file);
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("This video has no picture.");
      return new Footage(input, new VideoSampleSink(track), await track.getFirstTimestamp(), await rateOf(track));
    } catch (error) {
      input.dispose();
      throw error;
    }
  }

  async pictureAt(time: number): Promise<VideoSample | null> {
    const wanted = this.first + time + ROUNDING;
    if (wanted < this.at || wanted > this.at + FAR) await this.startAt(wanted);
    this.at = wanted;
    while (this.next && (this.next.timestamp <= wanted || !this.shown)) {
      this.shown?.close();
      this.shown = this.next;
      this.next = (await this.run?.next())?.value ?? null;
    }
    return this.shown;
  }

  private async startAt(time: number) {
    await this.stop();
    this.run = this.sink.samples(time);
    this.next = (await this.run.next()).value ?? null;
  }

  private async stop() {
    this.shown?.close();
    this.next?.close();
    this.shown = this.next = null;
    await this.run?.return();
    this.run = null;
  }

  [Symbol.dispose]() {
    void this.stop().catch(() => {});
    this.input.dispose();
  }
}

/** How many pictures a second there are in a file. */
export async function rateIn(file: Blob): Promise<number> {
  using input = openFile(file);
  const track = (await input.canRead()) ? await input.getPrimaryVideoTrack().catch(() => null) : null;
  return track ? await rateOf(track) : 30;
}

/** How many pictures a second a video has; recordings of a screen can say anything. */
export async function rateOf(track: InputVideoTrack): Promise<number> {
  const stats = await track.computePacketStats(100).catch(() => null);
  const rate = stats?.averagePacketRate ?? 0;
  return rate > 0 && Number.isFinite(rate) ? Math.min(60, rate) : 30;
}
