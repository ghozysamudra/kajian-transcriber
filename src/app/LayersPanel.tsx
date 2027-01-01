import { Button, cn, Loader, Tooltip } from "@cloudflare/kumo";
import { type ComponentProps, type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { parseClock } from "../export/draw.ts";
import { clock, exact } from "../export/plain.ts";
import { BACKGROUNDS, cssOf, matchesLook, PLAIN } from "../scene/background.ts";
import { SHORTEST } from "../scene/bars.ts";
import { isPlacedAt, placedAt, withinScales } from "../scene/drag.ts";
import { shifted } from "../scene/rows.ts";
import { isSeen, type Layer, scaleOf } from "../scene/scene.ts";
import { type Shade, SHADE_SIDES, shadeCss } from "../scene/shade.ts";
import { type Track, trackOf, tracksOf } from "../scene/tracks.ts";
import { lengthOf } from "../state/cut.ts";
import { files } from "../state/files.ts";
import { moveTrack, setLayer, shiftLayer, showBetween } from "../state/layers.ts";
import type { FrameShape } from "../state/library.ts";
import { currentTime, playback, seek } from "../state/playback.ts";
import { isBackdropHidden, ratioOf, RECORDING, SHAPE_NAMES } from "../state/scene.ts";
import { setBackground, setShape, useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { arranged, BACKDROP, choose } from "./arranged.ts";
import { addFiles, addShade, addText, copyChosen, nameOf, removeChosen, replaceWith } from "./arranging.ts";
import { TimeField } from "./AyahEditor.tsx";
import { useT } from "./i18n.ts";
import {
  CaretDownIcon,
  CaretUpIcon,
  ClockIcon,
  CopyIcon,
  EyeIcon,
  EyeSlashIcon,
  FillIcon,
  GripIcon,
  IconSwap,
  KIND_ICONS,
  ImageMissingIcon,
  LayersIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from "./icons.tsx";
import { useLayers, useShown } from "./Layers.tsx";
import { NumberField } from "./NumberField.tsx";
import { COPY_KEYS } from "./keys.ts";
import { ColorRow, IconButton, Keys, percent, PlaceGrid, Row, Segments, Toggle } from "./parts.tsx";
import { chooseAdded } from "./pick.ts";
import { Section, Setting, useIsGathered } from "./settings.tsx";
import { LetterSettings, TextPlacement } from "./TextSettings.tsx";

/** What is on the picture besides the subtitles: a list from the front to the back, and the settings of what is chosen in it. */
export function LayersPanel() {
  const layers = useLayers();
  const chosen = useStore(arranged, (s) => s.chosen);
  const reading = useStore(arranged, (s) => s.reading > 0);
  const layer = layers.find(({ id }) => id === chosen);
  const added = layers.some(({ file }) => file);
  const isGathered = useIsGathered();
  const m = useT();
  const add = (kind: "image" | "video") => chooseAdded(kind, (chosen) => void addFiles(chosen));
  return (
    <>
      <Section icon={LayersIcon} title={m.layersSection} action={reading && <Loader size={14} />}>
        <Setting id="layers" label={m.layersSection} also={`${m.addText} ${m.addImage} ${m.addVideo} ${m.addShade}`}>
          <div className="grid grid-cols-4 gap-2">
            <AddButton kind="text" label={m.addText} keys={["T"]} onAdd={addText} />
            <AddButton kind="image" label={m.addImage} onAdd={() => add("image")} />
            <AddButton kind="video" label={m.addVideo} onAdd={() => add("video")} />
            <AddButton kind="shade" label={m.addShade} onAdd={addShade} />
          </div>
          <LayerList layers={layers} chosen={layer?.id ?? BACKDROP} />
          <p className="text-xs text-pretty text-kumo-subtle">
            {added ? m.layersKept : m.layersHint} {!added && <span className="pointer-coarse:hidden">{m.layersDropHint}</span>}
          </p>
        </Setting>
      </Section>
      {layer && <LayerSettings key={layer.id} layer={layer} />}
      {(!layer || isGathered) && <BackdropSettings />}
    </>
  );
}

/** Adds a layer of a kind. */
function AddButton({ kind, label, keys, onAdd }: { kind: Exclude<Layer["kind"], "recording">; label: string; keys?: readonly string[]; onAdd: () => void }) {
  const Icon = KIND_ICONS[kind];
  const m = useT();
  return (
    <Tooltip
      content={
        <span className="flex items-center gap-2">
          {label} {keys && <Keys>{keys}</Keys>}
        </span>
      }
      render={
        <button
          type="button"
          aria-label={label}
          className="press relative flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-lg bg-kumo-control px-0.5 py-2 text-xs ring ring-kumo-line outline-kumo-focus hover:bg-kumo-tint focus-visible:outline-2"
          onClick={onAdd}
        >
          <PlusIcon size={12} className="absolute end-1 top-1 text-kumo-subtle" />
          <Icon size={18} className="text-kumo-subtle" />
          <span className="max-w-full truncate">{m.layerKinds[kind]}</span>
        </button>
      }
    />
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
  const tracks = tracksOf(layers).reverse();
  const trackName = (track: Track) => track.layers.map(nameOf).join(", ");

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
    const from = tracks.findIndex((track) => track.id === id);
    const to = Math.min(tracks.length - 1, Math.max(0, gap > from ? gap - 1 : gap));
    if (from < 0 || to === from) return;
    moveTrack(id, tracks.length - 1 - to);
    setMoved(m.layerMoved(trackName(tracks[from]), to + 1, tracks.length));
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
      const at = tracks.findIndex((track) => track.id === id);
      moveTo(id, e.key === "ArrowUp" ? at - 1 : at + 2);
      focus.current = id;
    },
  });
  const from = tracks.findIndex(({ id }) => id === grab.current?.id);
  const isMarked = (at: number) => gap === at && from >= 0 && at !== from && at !== from + 1;
  const gripFor = (track: Track) => (
    <Tooltip
      content={m.layerOrderHint}
      render={
        <button
          type="button"
          data-handle={track.id}
          aria-label={m.layerOrder(trackName(track))}
          className="grid h-9 w-6 cursor-grab touch-none place-items-center rounded text-kumo-subtle select-none outline-kumo-focus hover:text-kumo-default focus-visible:outline-2 active:cursor-grabbing"
          {...handle(track.id)}
        >
          <GripIcon size={16} />
        </button>
      }
    />
  );

  return (
    <>
      <ul ref={list} aria-label={m.layersSection} className="flex flex-col">
        {tracks.map((track, i) => (
          <li
            key={track.id}
            data-row
            className={cn(
              "relative",
              isMarked(i) && MARK,
              i === tracks.length - 1 && isMarked(tracks.length) && cn(MARK, "before:top-auto before:-bottom-px"),
              isDragged && i === from && "opacity-50",
            )}
          >
            {track.layers.length === 1 ? (
              <LayerRow layer={track.layers[0]} isChosen={track.layers[0].id === chosen} before={gripFor(track)} />
            ) : (
              <div className="flex items-stretch">
                <span className="relative grid w-7 shrink-0 place-items-center before:absolute before:inset-y-2 before:end-0.5 before:w-0.5 before:rounded-full before:bg-kumo-line">
                  {gripFor(track)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col ps-1">
                  {track.layers.map((layer) => (
                    <LayerRow key={layer.id} layer={layer} isChosen={layer.id === chosen} isGrouped />
                  ))}
                </div>
              </div>
            )}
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
  /** Part of a track with several layers, which has one handle on the side. */
  isGrouped?: boolean;
}

function ListRow({ name, detail, thumb, isChosen, onChoose, before, after, isGrouped = false }: ListRowProps) {
  return (
    <div className={cn("flex items-center rounded-lg pe-1 hover:bg-kumo-tint", isGrouped && "ps-1.5", isChosen && "bg-kumo-tint ring ring-kumo-line")}>
      {!isGrouped && <span className="grid w-7 shrink-0 place-items-center">{before}</span>}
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

function LayerRow({ layer, isChosen, before, isGrouped }: { layer: Layer; isChosen: boolean; before?: ReactNode; isGrouped?: boolean }) {
  const file = useStore(files, (s) => s.loaded[layer.file ?? ""]);
  const shown = useShown(layer);
  const length = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const m = useT();
  const name = nameOf(layer);
  const isPartly = shown.start > 0 || shown.end < length;
  const detail = layer.hidden ? m.layerHidden : file === null ? m.layerMissing : isPartly ? `${clock(shown.start)} – ${clock(Math.min(shown.end, length))}` : undefined;
  const Icon = file === null ? ImageMissingIcon : KIND_ICONS[layer.kind];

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
      isGrouped={isGrouped}
      thumb={
        layer.shade ? (
          <span style={{ background: shadeCss(layer.shade) }} />
        ) : file && layer.kind === "video" ? (
          // Safari shows nothing of a video that isn't played, unless it's told where to go.
          <video src={`${file.url}#t=${Math.min(layer.duration ?? 0.1, (layer.from ?? 0) + 0.1)}`} width={48} height={36} muted playsInline preload="metadata" />
        ) : file ? (
          <img src={file.url} alt="" draggable={false} />
        ) : (
          <Icon className="p-2" aria-hidden />
        )
      }
      before={before}
      after={
        <IconButton
          size="sm"
          label={layer.hidden ? m.layerShow(name) : m.layerHide(name)}
          icon={<IconSwap swapped={layer.hidden === true} from={<EyeIcon />} to={<EyeSlashIcon />} />}
          onClick={() => setLayer(layer.id, { hidden: !layer.hidden || undefined })}
        />
      }
    />
  );
}

// The settings of a layer

function LayerSettings({ layer }: { layer: Layer }) {
  const isGathered = useIsGathered();
  const isMissing = useStore(files, (s) => s.loaded[layer.file ?? ""] === null) && !isGathered;
  const layers = useLayers();
  const tracks = tracksOf(layers);
  const at = tracks.findIndex(({ id }) => id === trackOf(layer));
  const clips = useSession((s) => s.project?.clips);
  const length = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const timing = { clips, length };
  const canMove = (direction: 1 | -1) => (layer.id === RECORDING ? at + direction >= 0 && at + direction < tracks.length : shifted(layers, layer, direction, timing, "") !== null);
  const move = (direction: 1 | -1) => (layer.id === RECORDING ? moveTrack(RECORDING, at + direction) : shiftLayer(layer.id, direction));
  const m = useT();
  const set = (part: Partial<Layer>) => setLayer(layer.id, part, Object.keys(part).join());
  const replace = () => chooseAdded(layer.kind === "video" ? "video" : "image", ([file]) => void replaceWith(layer, file), false);
  return (
    <>
      <Section
        icon={KIND_ICONS[layer.kind]}
        title={nameOf(layer)}
        action={
          <div className="flex shrink-0">
            <IconButton size="sm" label={m.layerForward} icon={CaretUpIcon} disabled={!canMove(1)} onClick={() => move(1)} />
            <IconButton size="sm" label={m.layerBackward} icon={CaretDownIcon} disabled={!canMove(-1)} onClick={() => move(-1)} />
            {layer.file && <IconButton size="sm" label={m.layerReplace} icon={RefreshIcon} onClick={replace} />}
            {layer.id !== RECORDING && !layer.shade && <IconButton size="sm" label={m.layerCopy} keys={COPY_KEYS} icon={CopyIcon} onClick={copyChosen} />}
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
        {layer.shade ? <ShadeSettings id={layer.id} shade={layer.shade} /> : layer.text ? <LetterSettings layer={layer} text={layer.text} /> : <PlaceSettings layer={layer} set={set} />}
        <NumberField id="layerOpacity" label={m.opacityLabel} min={0.05} max={1} step={0.05} fine={0.01} value={layer.opacity} onChange={(opacity) => set({ opacity })} format={percent} />
        {!layer.shade && !layer.text && <NumberField id="layerRadius" label={m.roundCornersLabel} min={0} max={1} step={0.05} fine={0.01} value={layer.radius} onChange={(radius) => set({ radius })} format={percent} />}
      </Section>
      {layer.text && <TextPlacement layer={layer} text={layer.text} />}
      <LayerTimes layer={layer} />
      {layer.kind === "video" && (
        <Section icon={PlayIcon} title={m.addedVideoSection}>
          <Setting id="layerPlayback" label={m.addedVideoSection} also={`${m.layerLoop} ${m.layerVolume}`}>
            <Toggle label={m.layerLoop} checked={layer.loop === true} onChange={(loop) => set({ loop })} />
            {layer.volume !== undefined && <NumberField label={m.layerVolume} min={0} max={1} step={0.05} fine={0.01} value={layer.volume} onChange={(volume) => set({ volume })} format={percent} />}
          </Setting>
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
      <Setting id="layerSize" label={m.sizeLabel} also={`${m.layerFit} ${m.layerFill}`}>
        <NumberField
          label={m.sizeLabel}
          min={0.05}
          max={largest}
          step={0.05}
          fine={0.01}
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
      </Setting>
      <Setting id="layerPlace" label={m.positionSection}>
        <div className="flex items-start gap-4">
          <PlaceGrid isOn={(column, row) => isPlacedAt(layer, frame, column, row)} onPick={(column, row) => set(placedAt(layer, frame, column, row))} />
          <p className="text-sm text-pretty text-kumo-subtle">{m.layerPlaceHint}</p>
        </div>
      </Setting>
    </>
  );
}

/** Where a shade is dark, and how far that goes. */
function ShadeSettings({ id, shade }: { id: string; shade: Shade }) {
  const m = useT();
  const set = (part: Partial<Shade>) => setLayer(id, { shade: { ...shade, ...part } }, Object.keys(part).join());
  return (
    <Setting id="shade" label={m.layerShade} also={`${m.shadeReach} ${m.colorLabel}`}>
      <p className="text-xs text-pretty text-kumo-subtle">{m.shadeHint}</p>
      <div role="group" aria-label={m.gradientAngle} className="grid grid-cols-6 gap-2">
        {SHADE_SIDES.map((from) => (
          <Swatch key={from} name={m.shadeSides[from]} isOn={shade.from === from} background={`${shadeCss({ ...shade, from, reach: 1 })}, #a3a3a3`} onPick={() => set({ from })} />
        ))}
      </div>
      <ColorRow label={m.colorLabel} value={shade.color} onChange={(color) => set({ color })} />
      {shade.from !== "all" && <NumberField label={m.shadeReach} min={0.1} max={1} step={0.05} fine={0.01} value={shade.reach} onChange={(reach) => set({ reach })} format={percent} />}
    </Setting>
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
    <Section icon={ClockIcon} title={m.layerTimes}>
      <Setting id="layerTimes" label={m.layerTimes} also={`${m.layerAlways} ${m.layerPartly}`}>
        <Segments
          isAlone
          label={m.layerTimes}
          options={[
            ["always", m.layerAlways],
            ["partly", m.layerPartly],
          ]}
          value={isPartly ? "partly" : "always"}
          onChange={(value) => (value === "always" ? showBetween(layer.id, null) : isPartly || choosePart())}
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
      </Setting>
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
    <Section icon={FillIcon} title={m.layerBackdrop}>
      <Setting id="backdrop" label={m.layerBackdrop} also={BACKGROUNDS.map(({ name }) => `${name} ${m.backdropPresets[name] ?? ""}`).join(" ")}>
        {isHidden && <p className="text-xs text-pretty text-kumo-subtle">{m.backdropCovered}</p>}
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
        <Segments
          isAlone
          label={m.backdropAria}
          options={[
            ["solid", m.backdropSolid],
            ["gradient", m.backdropGradient],
          ]}
          value={isGradient ? "gradient" : "solid"}
          onChange={(value) => setBackground({ kind: value === "solid" ? "solid" : isGradient ? kind : "linear" })}
        />
        {isGradient ? (
          <>
            <Row label={m.gradientShape}>
              <Segments
                label={m.gradientShape}
                options={[
                  ["linear", m.gradientLinear],
                  ["radial", m.gradientRadial],
                ]}
                value={kind}
                onChange={(kind) => setBackground({ kind })}
              />
            </Row>
            <ColorRow label={m.gradientStart} value={color} onChange={(color) => setBackground({ color })} />
            <Toggle label={m.gradientMiddle} checked={middle !== null} onChange={(on) => setBackground({ middle: on ? "#7a2f5d" : null })} />
            {middle !== null && <ColorRow label={m.colorLabel} value={middle} onChange={(middle) => setBackground({ middle })} />}
            <ColorRow label={m.gradientEnd} value={end} onChange={(end) => setBackground({ end })} />
            {kind === "linear" && <NumberField label={m.gradientAngle} min={0} max={360} step={15} fine={1} value={angle} onChange={(angle) => setBackground({ angle })} format={DEGREES} />}
          </>
        ) : (
          <ColorRow label={m.colorLabel} value={color} onChange={(color) => setBackground({ color })} />
        )}
      </Setting>
      <ShapeRow />
    </Section>
  );
}

/** The shape of the frame. A recording with a picture can keep its own. */
function ShapeRow() {
  const picture = useSession((s) => Boolean(s.project?.picture));
  const isOwn = useSession((s) => Boolean(s.project?.picture && !s.project.framed));
  const shape = useSession((s) => s.project?.shape ?? "16:9");
  const m = useT();
  return (
    <Row id="shape" label={m.videoShapeLabel}>
      <Segments<FrameShape | "own">
        label={m.videoShapeLabel}
        options={picture ? [["own", m.shapeOriginal], ...SHAPE_NAMES] : SHAPE_NAMES}
        value={isOwn ? "own" : shape}
        onChange={(value) => setShape(value === "own" ? null : value)}
      />
    </Row>
  );
}
