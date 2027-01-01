import { Button, cn, Loader, Tabs, Tooltip } from "@cloudflare/kumo";
import {
  ArrowsClockwiseIcon,
  CaretDownIcon,
  CaretUpIcon,
  DotsSixVerticalIcon,
  EyeIcon,
  EyeSlashIcon,
  FilmStripIcon,
  GradientIcon,
  ImageBrokenIcon,
  ImageIcon,
  MonitorPlayIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { type ComponentProps, type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { parseClock } from "../export/draw.ts";
import { clock, exact } from "../export/plain.ts";
import { type Background, BACKGROUNDS, cssOf, matchesLook, PLAIN } from "../scene/background.ts";
import { SHORTEST } from "../scene/bars.ts";
import { isPlacedAt, placedAt, withinScales } from "../scene/drag.ts";
import { isSeen, type Layer, scaleOf } from "../scene/scene.ts";
import { type Shade, SHADE_SIDES, shadeCss } from "../scene/shade.ts";
import { lengthOf } from "../state/cut.ts";
import { files } from "../state/files.ts";
import { moveLayer, setLayer, showBetween } from "../state/layers.ts";
import type { FrameShape } from "../state/library.ts";
import { currentTime, playback, seek } from "../state/playback.ts";
import { isBackdropHidden, ratioOf, RECORDING, SHAPES } from "../state/scene.ts";
import { setBackground, setShape, useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { arranged, BACKDROP, choose } from "./arranged.ts";
import { addFiles, addShade, nameOf, removeChosen, replaceWith } from "./arranging.ts";
import { TimeField } from "./AyahEditor.tsx";
import { useT } from "./i18n.ts";
import { useLayers, useShown } from "./Layers.tsx";
import { ColorRow, IconButton, percent, PlaceGrid, Range, Row, Section, Toggle } from "./parts.tsx";
import { chooseAdded } from "./pick.ts";

/** What is on the picture besides the subtitles: a list from the front to the back, and the settings of what is chosen in it. */
export function LayersPanel() {
  const layers = useLayers();
  const chosen = useStore(arranged, (s) => s.chosen);
  const reading = useStore(arranged, (s) => s.reading > 0);
  const layer = layers.find(({ id }) => id === chosen);
  const added = layers.some(({ file }) => file);
  const m = useT();
  const add = (kind: "image" | "video") => chooseAdded(kind, (chosen) => void addFiles(chosen));
  return (
    <>
      <Section title={m.layersSection} action={reading && <Loader size={14} />}>
        <div className="grid grid-cols-2 gap-2 *:w-full *:justify-center">
          <Button size="sm" icon={ImageIcon} onClick={() => add("image")}>
            {m.addImage}
          </Button>
          <Button size="sm" icon={FilmStripIcon} onClick={() => add("video")}>
            {m.addVideo}
          </Button>
          <Button size="sm" className="col-span-2" icon={GradientIcon} onClick={addShade}>
            {m.addShade}
          </Button>
        </div>
        <LayerList layers={layers} chosen={layer?.id ?? BACKDROP} />
        <p className="text-xs text-pretty text-kumo-subtle">
          {added ? m.layersKept : m.layersHint} {!added && <span className="pointer-coarse:hidden">{m.layersDropHint}</span>}
        </p>
      </Section>
      {layer ? <LayerSettings key={layer.id} layer={layer} /> : <BackdropSettings />}
    </>
  );
}

// The list

/** Less is a click (px). */
const SLIP = 4;

function LayerList({ layers, chosen }: { layers: Layer[]; chosen: string }) {
  const background = useSession((s) => s.project?.background ?? PLAIN);
  const list = useRef<HTMLUListElement>(null);
  const grab = useRef<{ id: string; y: number; gap?: number } | null>(null);
  /** Between which rows what is dragged would go, counted from the front. */
  const [gap, setGap] = useState<number | null>(null);
  const [moved, setMoved] = useState("");
  const focus = useRef<string | null>(null);
  const m = useT();
  const rows = layers.toReversed();

  const handleOf = (id: string) => list.current?.querySelector<HTMLElement>(`[data-handle="${id}"]`);
  /** Moving a row in the page takes the focus away from it. */
  useLayoutEffect(() => {
    if (focus.current) handleOf(focus.current)?.focus();
    focus.current = null;
  });
  const isDragged = gap !== null;
  useEffect(() => {
    if (!isDragged) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      grab.current = null;
      setGap(null);
    };
    addEventListener("keydown", onKeyDown, true);
    return () => removeEventListener("keydown", onKeyDown, true);
  }, [isDragged]);

  const moveTo = (id: string, gap: number) => {
    const from = rows.findIndex((layer) => layer.id === id);
    const to = Math.min(rows.length - 1, Math.max(0, gap > from ? gap - 1 : gap));
    if (from < 0 || to === from) return;
    moveLayer(id, rows.length - 1 - to);
    setMoved(m.layerMoved(nameOf(rows[from]), to + 1, rows.length));
  };
  const handle = (id: string): ComponentProps<"button"> => ({
    onPointerDown: (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = { id, y: e.clientY };
    },
    onPointerMove: (e) => {
      const from = grab.current;
      if (!from || (from.gap === undefined && Math.abs(e.clientY - from.y) < SLIP)) return;
      const middles = [...(list.current?.querySelectorAll("[data-row]") ?? [])].map((row) => row.getBoundingClientRect()).map(({ top, height }) => top + height / 2);
      from.gap = middles.filter((middle) => middle < e.clientY).length;
      setGap(from.gap);
    },
    onPointerUp: () => {
      const from = grab.current;
      if (from?.gap !== undefined) moveTo(from.id, from.gap);
    },
    onLostPointerCapture: () => {
      grab.current = null;
      setGap(null);
    },
    onKeyDown: (e) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const at = rows.findIndex((layer) => layer.id === id);
      moveTo(id, e.key === "ArrowUp" ? at - 1 : at + 2);
      focus.current = id;
    },
  });
  const from = rows.findIndex(({ id }) => id === grab.current?.id);
  const isMarked = (at: number) => gap === at && from >= 0 && at !== from && at !== from + 1;

  return (
    <>
      <ul ref={list} aria-label={m.layersSection} className="flex flex-col">
        {rows.map((layer, i) => (
          <li
            key={layer.id}
            data-row
            className={cn("relative", isMarked(i) && MARK, i === rows.length - 1 && isMarked(rows.length) && cn(MARK, "before:top-auto before:-bottom-px"), isDragged && i === from && "opacity-50")}
          >
            <LayerRow layer={layer} isChosen={layer.id === chosen} handle={handle(layer.id)} />
          </li>
        ))}
        <li>
          <ListRow isChosen={chosen === BACKDROP} onChoose={() => choose(BACKDROP)} thumb={<span className="size-full" style={{ background: cssOf(background) }} />} name={m.layerBackdrop} />
        </li>
      </ul>
      <span role="status" className="sr-only">
        {moved}
      </span>
    </>
  );
}

/** The line where something would be dropped. */
const MARK = "before:absolute before:inset-x-0 before:-top-px before:z-1 before:h-0.5 before:rounded before:bg-kumo-brand";

interface ListRowProps {
  name: string;
  detail?: string;
  thumb: ReactNode;
  isChosen: boolean;
  onChoose: () => void;
  before?: ReactNode;
  after?: ReactNode;
}

function ListRow({ name, detail, thumb, isChosen, onChoose, before, after }: ListRowProps) {
  return (
    <div className={cn("flex items-center rounded-lg pe-1 hover:bg-kumo-tint", isChosen && "bg-kumo-tint ring ring-kumo-line")}>
      <span className="grid w-7 shrink-0 place-items-center">{before}</span>
      <button type="button" aria-pressed={isChosen} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md py-1.5 text-start outline-kumo-focus focus-visible:outline-2" onClick={onChoose}>
        <span className="grid h-9 w-12 shrink-0 place-items-center overflow-hidden rounded bg-neutral-500 text-white ring ring-kumo-hairline *:size-full *:object-cover">{thumb}</span>
        <span className="min-w-0">
          <span className="block truncate">{name}</span>
          {detail && <span className="block truncate text-xs tabular-nums text-kumo-subtle">{detail}</span>}
        </span>
      </button>
      {after}
    </div>
  );
}

function LayerRow({ layer, isChosen, handle }: { layer: Layer; isChosen: boolean; handle: ComponentProps<"button"> }) {
  const file = useStore(files, (s) => s.loaded[layer.file ?? ""]);
  const shown = useShown(layer);
  const length = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const m = useT();
  const name = nameOf(layer);
  const isPartly = shown.start > 0 || shown.end < length;
  const detail = layer.hidden ? m.layerHidden : file === null ? m.layerMissing : isPartly ? `${clock(shown.start)} – ${clock(Math.min(shown.end, length))}` : undefined;
  const Icon = file === null ? ImageBrokenIcon : layer.kind === "recording" ? MonitorPlayIcon : layer.kind === "video" ? FilmStripIcon : ImageIcon;

  const onChoose = () => {
    choose(layer.id);
    // What can't be seen now can't be arranged either.
    if (!playback.get().playing && !isSeen(shown, currentTime())) seek(shown.start);
  };
  return (
    <ListRow
      name={name}
      detail={detail}
      isChosen={isChosen}
      onChoose={onChoose}
      thumb={
        layer.shade ? (
          <span style={{ background: shadeCss(layer.shade) }} />
        ) : file && layer.kind === "video" ? (
          // Safari shows nothing of a video that isn't played, unless it's told where to go.
          <video src={`${file.url}#t=0.1`} muted playsInline preload="metadata" />
        ) : file ? (
          <img src={file.url} alt="" draggable={false} />
        ) : (
          <Icon className="p-2" aria-hidden />
        )
      }
      before={
        <Tooltip
          content={m.layerOrderHint}
          render={
            <button
              type="button"
              data-handle={layer.id}
              aria-label={m.layerOrder(name)}
              className="grid h-9 w-6 cursor-grab touch-none place-items-center rounded text-kumo-subtle outline-kumo-focus hover:text-kumo-default focus-visible:outline-2 active:cursor-grabbing"
              {...handle}
            >
              <DotsSixVerticalIcon size={16} />
            </button>
          }
        />
      }
      after={
        <IconButton
          size="sm"
          label={layer.hidden ? m.layerShow(name) : m.layerHide(name)}
          icon={layer.hidden ? EyeSlashIcon : EyeIcon}
          onClick={() => setLayer(layer.id, { hidden: !layer.hidden || undefined })}
        />
      }
    />
  );
}

// The settings of a layer

function LayerSettings({ layer }: { layer: Layer }) {
  const isMissing = useStore(files, (s) => s.loaded[layer.file ?? ""] === null);
  const layers = useLayers();
  const at = layers.indexOf(layer);
  const m = useT();
  const set = (part: Partial<Layer>) => setLayer(layer.id, part, Object.keys(part).join());
  const replace = () => chooseAdded(layer.kind === "video" ? "video" : "image", ([file]) => void replaceWith(layer, file), false);
  return (
    <>
      <Section
        title={nameOf(layer)}
        action={
          <div className="flex shrink-0">
            <IconButton size="sm" label={m.layerForward} icon={CaretUpIcon} disabled={at === layers.length - 1} onClick={() => moveLayer(layer.id, at + 1)} />
            <IconButton size="sm" label={m.layerBackward} icon={CaretDownIcon} disabled={at === 0} onClick={() => moveLayer(layer.id, at - 1)} />
            {layer.file && <IconButton size="sm" label={m.layerReplace} icon={ArrowsClockwiseIcon} onClick={replace} />}
            {layer.id !== RECORDING && <IconButton size="sm" label={m.layerRemove} icon={TrashIcon} onClick={removeChosen} />}
          </div>
        }
      >
        {isMissing && (
          <div className="flex flex-col items-start gap-2 rounded-lg bg-kumo-tint p-3 text-pretty text-kumo-strong">
            {m.layerMissingHint}
            <Button size="sm" variant="primary" onClick={replace}>
              {m.layerReplace}
            </Button>
          </div>
        )}
        {layer.shade ? <ShadeSettings id={layer.id} shade={layer.shade} /> : <PlaceSettings layer={layer} set={set} />}
        <Range label={m.opacityLabel} min={0.05} max={1} step={0.01} value={layer.opacity} onChange={(opacity) => set({ opacity })} format={percent} />
        {!layer.shade && <Range label={m.roundCornersLabel} min={0} max={1} step={0.01} value={layer.radius} onChange={(radius) => set({ radius })} format={percent} />}
      </Section>
      <LayerTimes layer={layer} />
      {layer.kind === "video" && (
        <Section title={m.addedVideoSection}>
          <Toggle label={m.layerLoop} checked={layer.loop === true} onChange={(loop) => set({ loop })} />
          {layer.volume !== undefined && <Range label={m.layerVolume} min={0} max={1} step={0.01} value={layer.volume} onChange={(volume) => set({ volume })} format={percent} />}
        </Section>
      )}
    </>
  );
}

/** How large a layer is, and where. */
function PlaceSettings({ layer, set }: { layer: Layer; set: (part: Partial<Layer>) => void }) {
  const ratio = useSession((s) => (s.project ? ratioOf(s.project) : 1));
  const m = useT();
  const frame = { width: ratio, height: 1 };
  // So large that it covers the frame, and half as much again.
  const largest = Math.ceil(scaleOf({ ...layer, fill: true }, frame) * 3) / 2;
  return (
    <>
      <Range
        label={m.sizeLabel}
        min={0.05}
        max={largest}
        step={0.01}
        value={Math.min(largest, scaleOf(layer, frame))}
        onChange={(scale) => set({ scale: withinScales(scale), fill: undefined })}
        format={percent}
      />
      <div role="group" aria-label={m.layerFillAria} className="grid grid-cols-2 gap-2 *:w-full *:justify-center *:aria-pressed:ring-2 *:aria-pressed:ring-kumo-brand">
        <Button size="sm" aria-pressed={!layer.fill && layer.scale === 1} onClick={() => set({ x: 50, y: 50, scale: 1, fill: undefined })}>
          {m.layerFit}
        </Button>
        <Button size="sm" aria-pressed={layer.fill === true} onClick={() => set({ fill: true })}>
          {m.layerFill}
        </Button>
      </div>
      <div className="flex items-start gap-4">
        <PlaceGrid isOn={(column, row) => isPlacedAt(layer, frame, column, row)} onPick={(column, row) => set(placedAt(layer, frame, column, row))} />
        <p className="text-sm text-pretty text-kumo-subtle">{m.layerPlaceHint}</p>
      </div>
    </>
  );
}

/** Where a shade is dark, and how far that goes. */
function ShadeSettings({ id, shade }: { id: string; shade: Shade }) {
  const m = useT();
  const set = (part: Partial<Shade>) => setLayer(id, { shade: { ...shade, ...part } }, Object.keys(part).join());
  return (
    <>
      <p className="text-xs text-pretty text-kumo-subtle">{m.shadeHint}</p>
      <div role="group" aria-label={m.gradientAngle} className="grid grid-cols-6 gap-2">
        {SHADE_SIDES.map((from) => (
          <Swatch key={from} name={m.shadeSides[from]} isOn={shade.from === from} background={`${shadeCss({ ...shade, from, reach: 1 })}, #a3a3a3`} onPick={() => set({ from })} />
        ))}
      </div>
      <ColorRow label={m.colorLabel} value={shade.color} onChange={(color) => set({ color })} />
      {shade.from !== "all" && <Range label={m.shadeReach} min={0.1} max={1} step={0.01} value={shade.reach} onChange={(reach) => set({ reach })} format={percent} />}
    </>
  );
}

/** A button that looks like what it gives. */
function Swatch({ name, isOn, background, onPick }: { name: string; isOn: boolean; background: string; onPick: () => void }) {
  return (
    <Tooltip
      content={name}
      render={
        <button
          type="button"
          aria-label={name}
          aria-pressed={isOn}
          className="aspect-square cursor-pointer rounded-md ring ring-kumo-line outline-kumo-focus focus-visible:outline-2 focus-visible:outline-offset-3 aria-pressed:ring-2 aria-pressed:ring-kumo-brand aria-pressed:ring-offset-2 aria-pressed:ring-offset-kumo-base"
          style={{ background }}
          onClick={onPick}
        />
      }
    />
  );
}

/** For this long a layer is seen when it's first said to be seen only in a part (s). */
const USUAL = 5;

function LayerTimes({ layer }: { layer: Layer }) {
  const length = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const shown = useShown(layer);
  /** What is being written, until the field is left. */
  const [typed, setTyped] = useState<{ side: "start" | "end"; text: string } | null>(null);
  const problemId = useId();
  const m = useT();
  const [start, end] = [shown.start, Math.min(shown.end, length)];
  const isPartly = layer.start !== undefined || layer.end !== undefined;
  const problem = typed !== null && parseClock(typed.text) === null;

  /** Puts one side somewhere else. Past the other, it takes that along. */
  const put = (side: "start" | "end", time: number) => {
    setTyped(null);
    const span = Math.max(SHORTEST, end - start);
    const at = side === "start" ? Math.min(length - SHORTEST, Math.max(0, time)) : Math.min(length, Math.max(SHORTEST, time));
    if (side === "start") showBetween(layer.id, { start: at, end: at > end - SHORTEST ? Math.min(length, at + span) : end }, "times");
    else showBetween(layer.id, { start: at < start + SHORTEST ? Math.max(0, at - span) : start, end: at }, "times");
  };
  const finish = () => {
    const time = typed && parseClock(typed.text);
    if (typed && time !== null) put(typed.side, time);
    else setTyped(null);
  };
  const choosePart = () => {
    const from = Math.min(currentTime(), Math.max(0, length - 1));
    if (length > 0) showBetween(layer.id, { start: from, end: Math.min(length, from + (layer.duration ?? USUAL)) });
  };
  const field = (side: "start" | "end", label: string, time: number) => (
    <TimeField
      label={label}
      value={typed?.side === side ? typed.text : exact(time)}
      problemId={typed?.side === side && problem ? problemId : undefined}
      onChange={(text) => setTyped({ side, text })}
      onPick={(time) => put(side, time)}
    />
  );

  return (
    <Section title={m.layerTimes}>
      <Tabs
        size="sm"
        aria-label={m.layerTimes}
        tabs={[
          { value: "always", label: m.layerAlways },
          { value: "partly", label: m.layerPartly },
        ]}
        value={isPartly ? "partly" : "always"}
        onValueChange={(value) => (value === "always" ? showBetween(layer.id, null) : isPartly || choosePart())}
      />
      {isPartly && (
        <div className="flex flex-col gap-3" onBlur={finish} onKeyDown={(e: KeyboardEvent) => e.key === "Enter" && finish()}>
          {field("start", m.startLabel, start)}
          {field("end", m.endLabel, end)}
          {problem && (
            <p id={problemId} className="text-xs text-pretty text-kumo-danger">
              {m.timeUnreadable}
            </p>
          )}
        </div>
      )}
    </Section>
  );
}

// The background

const DEGREES = { style: "unit", unit: "degree", unitDisplay: "narrow" } as const;

function BackdropSettings() {
  const background = useSession((s) => s.project?.background ?? PLAIN);
  const isHidden = useSession((s) => s.project !== null && isBackdropHidden(s.project));
  const m = useT();
  const { kind, color, middle, end, angle } = background;
  const isGradient = kind !== "solid";
  return (
    <Section title={m.layerBackdrop}>
      <div className="grid grid-cols-6 gap-2">
        {BACKGROUNDS.map(({ name, look }) => (
          <Swatch
            key={name}
            name={m.backdropPresets[name] ?? name}
            isOn={matchesLook(background, look)}
            background={cssOf({ ...PLAIN, ...look })}
            onPick={() => setBackground({ middle: null, ...look })}
          />
        ))}
      </div>
      <Tabs
        size="sm"
        aria-label={m.backdropAria}
        tabs={[
          { value: "solid", label: m.backdropSolid },
          { value: "gradient", label: m.backdropGradient },
        ]}
        value={isGradient ? "gradient" : "solid"}
        onValueChange={(value) => setBackground({ kind: value === "solid" ? "solid" : isGradient ? kind : "linear" })}
      />
      {isGradient ? (
        <>
          <Row label={m.gradientShape}>
            <Tabs
              size="sm"
              aria-label={m.gradientShape}
              tabs={[
                { value: "linear", label: m.gradientLinear },
                { value: "radial", label: m.gradientRadial },
              ]}
              value={kind}
              onValueChange={(value) => setBackground({ kind: value as Background["kind"] })}
            />
          </Row>
          <ColorRow label={m.gradientStart} value={color} onChange={(color) => setBackground({ color })} />
          <Toggle label={m.gradientMiddle} checked={middle !== null} onChange={(on) => setBackground({ middle: on ? "#7a2f5d" : null })} />
          {middle !== null && <ColorRow label={m.colorLabel} value={middle} onChange={(middle) => setBackground({ middle })} />}
          <ColorRow label={m.gradientEnd} value={end} onChange={(end) => setBackground({ end })} />
          {kind === "linear" && <Range label={m.gradientAngle} min={0} max={360} step={5} value={angle} onChange={(angle) => setBackground({ angle })} format={DEGREES} />}
        </>
      ) : (
        <ColorRow label={m.colorLabel} value={color} onChange={(color) => setBackground({ color })} />
      )}
      <ShapeRow />
      {isHidden && <p className="text-xs text-pretty text-kumo-subtle">{m.backdropCovered}</p>}
    </Section>
  );
}

/** The shape of the frame. A recording with a picture can keep its own. */
function ShapeRow() {
  const picture = useSession((s) => Boolean(s.project?.picture));
  const isOwn = useSession((s) => Boolean(s.project?.picture && !s.project.framed));
  const shape = useSession((s) => s.project?.shape ?? "16:9");
  const m = useT();
  const shapes = Object.keys(SHAPES).map((value) => ({ value, label: value }));
  return (
    <Row label={m.videoShapeLabel}>
      <Tabs
        size="sm"
        aria-label={m.videoShapeLabel}
        tabs={picture ? [{ value: "own", label: m.shapeOriginal }, ...shapes] : shapes}
        value={isOwn ? "own" : shape}
        onValueChange={(value) => setShape(value === "own" ? null : (value as FrameShape))}
      />
    </Row>
  );
}
