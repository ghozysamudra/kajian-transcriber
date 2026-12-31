import { cn, Select, Slider, Tabs } from "@cloudflare/kumo";
import { type ReactNode, useMemo } from "react";
import { useActiveTrack, useSubtitles } from "../state/cues.ts";
import type { FrameShape } from "../state/library.ts";
import { setShape, setStyle, useSession } from "../state/session.ts";
import { ARABIC_FONTS, arabicFont, type Font, LATIN_FONTS, latinFont, nearestWeight } from "../style/fonts.ts";
import { matchesPreset, PRESETS, STYLE_DEFAULTS, type SubtitleStyle } from "../style/style.ts";
import { useT } from "./i18n.ts";
import { Row, Section, Toggle } from "./parts.tsx";
import { SHAPES } from "./Player.tsx";
import { Subtitle } from "./Subtitle.tsx";

const percent = { style: "percent", maximumFractionDigits: 0 } as const;
const SAMPLE = [["الحمد لله", "segala", "puji"].map((text, index) => ({ text, index }))];

/** How the subtitles look and where they are. */
export function LookPanel() {
  const style = useSession((s) => s.project?.style ?? STYLE_DEFAULTS);
  const picture = useSession((s) => Boolean(s.project?.picture));
  const shape = useSession((s) => s.project?.shape ?? "16:9");
  const track = useActiveTrack();
  const { cues } = useSubtitles();
  const verses = useMemo(() => cues.some((cue) => cue.verse?.below), [cues]);
  const m = useT();
  return (
    <>
      <Section title={m.styleSection}>
        <div className="grid grid-cols-2 gap-2">
          {PRESETS.map(({ name, look }) => {
            const on = matchesPreset(style, look);
            return (
              <button
                key={name}
                type="button"
                aria-pressed={on}
                className={cn(
                  "cursor-pointer overflow-hidden rounded-lg text-start ring ring-kumo-hairline outline-kumo-focus transition-shadow hover:ring-kumo-line focus-visible:outline-2 focus-visible:outline-offset-2",
                  on && "ring-2 ring-kumo-brand hover:ring-kumo-brand",
                )}
                onClick={() => setStyle(look)}
              >
                <span className="frame grid h-14 place-items-center">
                  <Subtitle lines={SAMPLE} style={{ ...STYLE_DEFAULTS, ...look, size: look.size * 4.6 }} spoken={1} />
                </span>
                <span className="block bg-kumo-base px-2 py-1 text-xs">{m.presets[name] ?? name}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title={m.textSection}>
        <FontRow fonts={LATIN_FONTS} label={m.fontLabel} value={style.font} onChange={(font) => setStyle({ font })} />
        <Row label={m.weightLabel}>
          <Select
            aria-label={m.weightLabel}
            size="sm"
            className="w-40"
            items={Object.fromEntries(latinFont(style.font).weights.map((w) => [w, m.weights[w]]))}
            value={String(nearestWeight(latinFont(style.font), style.weight))}
            onValueChange={(weight) => setStyle({ weight: Number(weight) })}
          />
        </Row>
        <Range label={m.sizeLabel} min={2} max={14} step={0.1} value={style.size} onChange={(size) => setStyle({ size })} format={{ maximumFractionDigits: 1, minimumFractionDigits: 1 }} />
        <ColorRow label={m.colorLabel} value={style.color} onChange={(color) => setStyle({ color })} />
        <Toggle label={m.uppercaseLabel} checked={style.uppercase} onChange={(uppercase) => setStyle({ uppercase })} />
      </Section>

      <Section title={m.arabicSection}>
        <FontRow fonts={ARABIC_FONTS} label={m.fontLabel} value={style.arabicFont} onChange={(name) => setStyle({ arabicFont: name })} arabic />
        <Range label={m.arabicScaleLabel} min={0.8} max={2.2} step={0.05} value={style.arabicScale} onChange={(arabicScale) => setStyle({ arabicScale })} format={percent} />
        <Toggle label={m.ownColorLabel} checked={style.arabicColor !== null} onChange={(own) => setStyle({ arabicColor: own ? "#f0cf7a" : null })} />
        {style.arabicColor !== null && <ColorRow label={m.colorLabel} value={style.arabicColor} onChange={(arabicColor) => setStyle({ arabicColor })} />}
      </Section>

      {verses && (
        <Section title={m.belowSection}>
          <Range label={m.arabicScaleLabel} min={0.55} max={1.3} step={0.05} value={style.belowScale} onChange={(belowScale) => setStyle({ belowScale })} format={percent} />
          <Toggle label={m.ownColorLabel} checked={style.belowColor !== null} onChange={(own) => setStyle({ belowColor: own ? "#f3ead2" : null })} />
          {style.belowColor !== null && <ColorRow label={m.colorLabel} value={style.belowColor} onChange={(belowColor) => setStyle({ belowColor })} />}
        </Section>
      )}

      <Section title={m.spokenWordSection}>
        <Tabs
          size="sm"
          aria-label={m.spokenWordAria}
          tabs={[
            { value: "none", label: m.notMarked },
            { value: "color", label: m.colorLabel },
            { value: "box", label: m.boxTab },
          ]}
          value={style.highlight}
          onValueChange={(highlight) => setStyle({ highlight: highlight as SubtitleStyle["highlight"] })}
        />
        {style.highlight !== "none" && (
          <>
            <ColorRow label={m.colorLabel} value={style.highlightColor} onChange={(highlightColor) => setStyle({ highlightColor })} />
            {track !== "original" && <p className="text-xs text-pretty text-kumo-subtle">{m.translatedTimingHint}</p>}
          </>
        )}
      </Section>

      <Section title={m.backgroundSection}>
        <Tabs
          size="sm"
          aria-label={m.backgroundAria}
          tabs={[
            { value: "edge", label: m.outlineAndShadow },
            { value: "box", label: m.boxTab },
          ]}
          value={style.box ? "box" : "edge"}
          onValueChange={(value) => setStyle({ box: value === "box" })}
        />
        {style.box ? (
          <>
            <ColorRow label={m.colorLabel} value={style.boxColor} onChange={(boxColor) => setStyle({ boxColor })} />
            <Range label={m.opacityLabel} min={0.1} max={1} step={0.01} value={style.boxOpacity} onChange={(boxOpacity) => setStyle({ boxOpacity })} format={percent} />
            <Range label={m.roundCornersLabel} min={0} max={80} step={1} value={style.boxRadius} onChange={(boxRadius) => setStyle({ boxRadius })} />
          </>
        ) : (
          <>
            <Range label={m.outlineLabel} min={0} max={24} step={1} value={style.outline} onChange={(outline) => setStyle({ outline })} />
            {style.outline > 0 && <ColorRow label={m.outlineColorLabel} value={style.outlineColor} onChange={(outlineColor) => setStyle({ outlineColor })} />}
            <Range label={m.shadowLabel} min={0} max={100} step={1} value={style.shadow} onChange={(shadow) => setStyle({ shadow })} />
          </>
        )}
      </Section>

      <Section title={m.positionSection}>
        {!picture && (
          <Row label={m.videoShapeLabel}>
            <Tabs
              size="sm"
              aria-label={m.videoShapeAria}
              tabs={Object.keys(SHAPES).map((value) => ({ value, label: value }))}
              value={shape}
              onValueChange={(value) => setShape(value as FrameShape)}
            />
          </Row>
        )}
        <div className="flex items-start gap-4">
          <PositionGrid style={style} />
          <p className="text-sm text-pretty text-kumo-subtle">{m.positionHint}</p>
        </div>
        <Range label={m.widestLineLabel} min={0.3} max={1} step={0.01} value={style.width / 100} onChange={(width) => setStyle({ width: Math.round(width * 100) })} format={percent} />
      </Section>
    </>
  );
}

const COLUMNS = [
  { name: "left", x: 5, align: "left" },
  { name: "center", x: 50, align: "center" },
  { name: "right", x: 95, align: "right" },
] as const;
const ROWS = [
  { name: "Top", y: 8 },
  { name: "Middle", y: 50 },
  { name: "Bottom", y: 92 },
] as const;

function PositionGrid({ style }: { style: SubtitleStyle }) {
  const m = useT();
  return (
    <div className="grid shrink-0 grid-cols-3 gap-px overflow-hidden rounded-md bg-kumo-line ring ring-kumo-line">
      {ROWS.flatMap(({ name: row, y }) =>
        COLUMNS.map(({ name: column, x, align }) => {
          const on = Math.abs(style.x - x) < 1 && Math.abs(style.y - y) < 1;
          return (
            <button
              key={row + column}
              type="button"
              aria-label={`${m.posRows[row]} ${m.posCols[column]}`}
              aria-pressed={on}
              className="grid h-7 w-10 cursor-pointer place-items-center bg-kumo-base outline-kumo-focus hover:bg-kumo-tint focus-visible:z-1 focus-visible:outline-2"
              onClick={() => setStyle({ x, y, align })}
            >
              <span className={cn("h-1 w-4 rounded-full bg-kumo-line", on && "bg-kumo-brand")} />
            </button>
          );
        }),
      )}
    </div>
  );
}

function Range({ label, onChange, ...props }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; format?: Intl.NumberFormatOptions }) {
  const m = useT();
  return <Slider size="sm" label={label} locale={m.langTag} getAriaLabel={() => label} onValueChange={onChange} {...props} />;
}

function FontRow({ fonts, label, value, onChange, arabic }: { fonts: readonly Font[]; label: string; value: string; onChange: (name: string) => void; arabic?: boolean }) {
  const own = arabic ? arabicFont(value) : latinFont(value);
  return (
    <Row label={label}>
      <Select
        aria-label={label}
        size="sm"
        className="w-40"
        value={own.name}
        items={Object.fromEntries(
          fonts.map((f): [string, ReactNode] => [
            f.name,
            <span key={f.name} style={arabic ? undefined : { fontFamily: `"${f.css}"` }}>
              {f.name}
            </span>,
          ]),
        )}
        onValueChange={(name) => name && onChange(name)}
      />
    </Row>
  );
}

function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  return (
    <Row label={label}>
      <label className="flex h-6.5 w-40 cursor-pointer items-center gap-2 rounded-md bg-kumo-control px-1 text-xs ring ring-kumo-line outline-kumo-focus has-focus-visible:outline-2">
        <input type="color" aria-label={label} value={value} className="size-4.5 cursor-pointer appearance-none rounded-sm border-0 bg-transparent p-0 outline-none swatch" onChange={(e) => onChange(e.target.value)} />
        <span className="uppercase tabular-nums">{value}</span>
      </label>
    </Row>
  );
}
