import { cn, Select, Tabs } from "@cloudflare/kumo";
import { type ReactNode, useMemo } from "react";
import { useActiveTrack, useSubtitles } from "../state/cues.ts";
import type { FrameShape } from "../state/library.ts";
import { SHAPES } from "../state/scene.ts";
import { setPlace, setShape, setStyle, useSession } from "../state/session.ts";
import { ARABIC_FONTS, arabicFont, type Font, LATIN_FONTS, latinFont, nearestWeight } from "../style/fonts.ts";
import { matchesPreset, type Place, PRESETS, STYLE_DEFAULTS, type SubtitleStyle, takenApart, verseGap } from "../style/style.ts";
import { useT } from "./i18n.ts";
import { ColorRow, percent, PlaceGrid, Range, Row, Section, Toggle } from "./parts.tsx";
import { Subtitle } from "./Subtitle.tsx";

const SAMPLE = [["الحمد لله", "segala", "puji"].map((text, index) => ({ text, index }))];
const SECONDS = { style: "unit", unit: "second", unitDisplay: "narrow", maximumFractionDigits: 2 } as const;

/** How the subtitles look and where they are. */
export function LookPanel() {
  const style = useSession((s) => s.project?.style ?? STYLE_DEFAULTS);
  const picture = useSession((s) => Boolean(s.project?.picture));
  const shape = useSession((s) => s.project?.shape ?? "16:9");
  const track = useActiveTrack();
  const { cues } = useSubtitles();
  const verses = useMemo(() => cues.some((cue) => cue.verse?.below), [cues]);
  const versePlace = useMemo(() => cues.some((cue) => cue.verse), [cues]) ? style.versePlace : null;
  /** Whether nothing but translations are in the other place. */
  const onlyBelow = useMemo(() => cues.every((cue) => cue.verse), [cues]);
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
          {/* Apart from the verse, it is where it was put. */}
          {!versePlace && <Range label={m.belowGapLabel} min={0} max={300} step={1} value={Math.round(verseGap(style) * 100)} onChange={(belowGap) => setStyle({ belowGap })} />}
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
            <Range label={m.paddingXLabel} min={0} max={200} step={1} value={style.boxPadX} onChange={(boxPadX) => setStyle({ boxPadX })} />
            <Range label={m.paddingYLabel} min={0} max={200} step={1} value={style.boxPadY} onChange={(boxPadY) => setStyle({ boxPadY })} />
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
        {(verses || versePlace) && (
          <Toggle label={m.versesApart} checked={versePlace !== null} onChange={(apart) => setStyle(apart ? takenApart(style) : { versePlace: null })} />
        )}
        {versePlace && <PlaceSettings name={m.ayahLabel} hint={m.positionHint} place={versePlace} onChange={(part) => setPlace(true, part)} />}
        <PlaceSettings {...(versePlace ? { name: onlyBelow ? m.ayahMeaning : m.besidesVerses } : { hint: m.positionHint })} place={style} onChange={(part) => setPlace(false, part)} />
      </Section>

      <Section title={m.fadeSection}>
        <Range label={m.fadeInLabel} min={0} max={2} step={0.05} value={style.fadeIn} onChange={(fadeIn) => setStyle({ fadeIn })} format={SECONDS} />
        <Range label={m.fadeOutLabel} min={0} max={2} step={0.05} value={style.fadeOut} onChange={(fadeOut) => setStyle({ fadeOut })} format={SECONDS} />
      </Section>
    </>
  );
}

/** Where the subtitles go at each side of the frame. */
const COLUMNS = { [-1]: { x: 5, align: "left" }, 0: { x: 50, align: "center" }, 1: { x: 95, align: "right" } } as const;
const ROWS = { [-1]: 8, 0: 50, 1: 92 } as const;

/** Where something is, and how wide its lines are. `name`: what it is, if there is more than one. */
function PlaceSettings({ name, hint, place, onChange }: { name?: string; hint?: string; place: Place; onChange: (part: Partial<Place>) => void }) {
  const m = useT();
  return (
    <div role="group" aria-label={name ?? m.positionSection} className="flex flex-col gap-3">
      <div className="flex items-start gap-4">
        <PlaceGrid
          isOn={(column, row) => Math.abs(place.x - COLUMNS[column].x) < 1 && Math.abs(place.y - ROWS[row]) < 1}
          onPick={(column, row) => onChange({ ...COLUMNS[column], y: ROWS[row] })}
        />
        <div className="text-sm text-pretty">
          {name && <p>{name}</p>}
          {hint && <p className="text-kumo-subtle">{hint}</p>}
        </div>
      </div>
      <Range label={m.widestLineLabel} min={0.3} max={1} step={0.01} value={place.width / 100} onChange={(width) => onChange({ width: Math.round(width * 100) })} format={percent} />
    </div>
  );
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
