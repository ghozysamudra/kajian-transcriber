import { Button, cn } from "@cloudflare/kumo";
import { useMemo } from "react";
import { styleOf, useActiveTrack, useArabicFonts, useSubtitles } from "../state/cues.ts";
import { SHAPE_NAMES } from "../state/scene.ts";
import { setPlace, setShape, setStyle, useSession } from "../state/session.ts";
import { ARABIC_FONTS, arabicFont, LATIN_FONTS, latinFont, nearestWeight } from "../style/fonts.ts";
import { lineGap, matchesPreset, pixelsOf, type Place, PRESETS, referenceApart, secondBelowGap, sizeOf, STYLE_DEFAULTS, takenApart, verseGap } from "../style/style.ts";
import { EffectSection } from "./EffectSection.tsx";
import { type SettingId, useT } from "./i18n.ts";
import { FadeIcon, GridIcon, HighlightIcon, PaletteIcon, RightToLeftIcon, TextBoxIcon, TextIcon, TranslateIcon } from "./icons.tsx";
import { NumberField, Pair } from "./NumberField.tsx";
import { ColorRow, InfoTip, percent, PlaceGrid, Row, Segments, type Side, sideName, Toggle } from "./parts.tsx";
import { Section, Setting, useIsGathered } from "./settings.tsx";
import { Subtitle } from "./Subtitle.tsx";
import { BackingSettings, FontRow, USUAL_SIZES, WeightSelect } from "./TextParts.tsx";

const SECONDS = { style: "unit", unit: "second", unitDisplay: "narrow", maximumFractionDigits: 2 } as const;

/** How the subtitles look and where they are, and what a recitation sounds like. */
export function LookPanel() {
  const style = useSession((s) => s.project?.style ?? STYLE_DEFAULTS);
  /** Verses can need another font than the one that was chosen. */
  const written = useSession((s) => (s.project ? styleOf(s.project) : STYLE_DEFAULTS)).arabicFont;
  const arabicFonts = useArabicFonts();
  const picture = useSession((s) => Boolean(s.project?.picture));
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const shape = useSession((s) => s.project?.shape ?? "16:9");
  const track = useActiveTrack();
  const { cues } = useSubtitles();
  const hasVerses = useMemo(() => cues.some((cue) => cue.verse), [cues]);
  const hasReferences = useMemo(() => cues.some((cue) => cue.verse?.reference), [cues]);
  const hasMeaning = useMemo(() => cues.some((cue) => cue.verse?.meaning), [cues]);
  const hasSecondMeaning = useMemo(() => cues.some((cue) => cue.verse?.secondMeaning), [cues]);
  const verses = useMemo(() => cues.some((cue) => cue.verse?.below || cue.verse?.secondMeaning || cue.verse?.reference), [cues]);
  const bilingual = useMemo(() => cues.some((cue) => cue.second), [cues]);
  const versePlace = hasVerses ? style.versePlace : null;
  const referencePlace = hasReferences ? style.referencePlace : null;
  /** Whether nothing but verses are in the subtitles. */
  const onlyBelow = useMemo(() => cues.every((cue) => cue.verse), [cues]);
  const isGathered = useIsGathered();
  // The layers have it too.
  const hasShape = !picture && !isGathered;
  const m = useT();
  const sample = useMemo(() => [[{ text: "الحمد لله" }], [{ text: m.presetSample[0], index: 1 }, { text: m.presetSample[1] }]], [m]);
  const isMoved =
    style.x !== STYLE_DEFAULTS.x ||
    style.y !== STYLE_DEFAULTS.y ||
    style.align !== STYLE_DEFAULTS.align ||
    style.width !== STYLE_DEFAULTS.width ||
    versePlace !== null ||
    referencePlace !== null;
  const preset = PRESETS.find(({ look }) => matchesPreset(style, look))?.name;
  const marks = [
    ["none", m.notMarked],
    ["color", m.colorLabel],
    ["box", m.boxTab],
  ] as const;
  const seconds = (time: number) => time.toLocaleString(m.langTag, SECONDS);
  return (
    <>
      <Section id="style" icon={PaletteIcon} title={m.styleSection} summary={preset ? (m.presets[preset] ?? preset) : m.customLook}>
        <Setting id="presets" label={m.presetsLabel} also={PRESETS.map(({ name }) => `${name} ${m.presets[name] ?? ""}`).join(" ")}>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
            {PRESETS.map(({ name, look }) => (
              <button
                key={name}
                type="button"
                aria-pressed={name === preset}
                className={cn(
                  "press cursor-pointer overflow-hidden rounded-lg text-start ring ring-kumo-hairline outline-kumo-focus hover:ring-kumo-line focus-visible:outline-2 focus-visible:outline-offset-2",
                  name === preset && "ring-2 ring-kumo-brand hover:ring-kumo-brand",
                )}
                onClick={() => setStyle(look)}
              >
                <span className="frame grid h-12 place-items-center">
                  <Subtitle lines={sample} style={{ ...STYLE_DEFAULTS, ...look, arabicFont: arabicFonts.includes(arabicFont(look.arabicFont)) ? look.arabicFont : arabicFonts[0].name, size: look.size * 4.2 }} spoken={1} />
                </span>
                <span className="block bg-kumo-base px-1.5 py-1 text-xs">{m.presets[name] ?? name}</span>
              </button>
            ))}
          </div>
        </Setting>
      </Section>

      <Section id="text" icon={TextIcon} title={m.textSection} summary={`${latinFont(style.font).name}, ${m.weights[nearestWeight(latinFont(style.font), style.weight)]}`}>
        <FontRow id="font" fonts={LATIN_FONTS} label={m.fontLabel} value={style.font} onChange={(font) => setStyle({ font })} />
        <Row id="weight" label={m.weightLabel} also={Object.values(m.weights).join(" ")}>
          <WeightSelect font={style.font} value={style.weight} className="w-40" onChange={(weight) => setStyle({ weight })} />
        </Row>
        <NumberField id="size" label={m.sizeLabel} min={20} max={160} step={1} usual={USUAL_SIZES} value={pixelsOf(style.size)} onChange={(size) => setStyle({ size: sizeOf(size) })} />
        <ColorRow id="color" label={m.colorLabel} value={style.color} onChange={(color) => setStyle({ color })} />
        <Toggle id="uppercase" label={m.uppercaseLabel} checked={style.uppercase} onChange={(uppercase) => setStyle({ uppercase })} />
      </Section>

      <Section id="arabic" icon={RightToLeftIcon} title={m.arabicSection} summary={arabicFont(written).name} folded={!recited}>
        <FontRow
          id="arabicFont"
          fonts={arabicFonts}
          label={m.fontLabel}
          also={ARABIC_FONTS.map(({ name }) => name).join(" ")}
          hint={arabicFonts.length < ARABIC_FONTS.length ? m.quranFontsHint : undefined}
          value={written}
          onChange={(name) => setStyle({ arabicFont: name })}
          arabic
        />
        <NumberField id="arabicScale" label={m.arabicScaleLabel} min={0.8} max={2.6} step={0.05} fine={0.01} value={style.arabicScale} onChange={(arabicScale) => setStyle({ arabicScale })} format={percent} />
        <OwnColor id="arabicColor" value={style.arabicColor} usual="#f0cf7a" onChange={(arabicColor) => setStyle({ arabicColor })} />
      </Section>

      {(verses || bilingual) && (
        <Section
          id="below"
          icon={TranslateIcon}
          title={bilingual ? m.secondText : hasSecondMeaning ? m.mainMeaningSection : m.belowSection}
          summary={style.belowScale.toLocaleString(m.langTag, percent)}
          folded
        >
          <NumberField id="belowScale" label={m.arabicScaleLabel} min={0.55} max={1.3} step={0.05} fine={0.01} value={style.belowScale} onChange={(belowScale) => setStyle({ belowScale })} format={percent} />
          {/* Apart from the verse, it is where it was put. */}
          {((!versePlace && (!referencePlace || hasMeaning || hasSecondMeaning)) || bilingual) && (
            <NumberField
              id="belowGap"
              label={bilingual ? m.secondGapLabel : m.belowGapLabel}
              min={0}
              max={300}
              step={5}
              fine={1}
              value={Math.round((bilingual ? lineGap : verseGap)(style) * 100)}
              onChange={(belowGap) => setStyle({ belowGap })}
            />
          )}
          <OwnColor id="belowColor" value={style.belowColor} usual="#f3ead2" onChange={(belowColor) => setStyle({ belowColor })} />
        </Section>
      )}

      {hasSecondMeaning && (
        <Section
          id="secondBelow"
          icon={TranslateIcon}
          title={m.secondBelowSection}
          summary={
            style.secondBelowItalic
              ? `${style.secondBelowScale.toLocaleString(m.langTag, percent)} · ${m.italicLabel}`
              : style.secondBelowScale.toLocaleString(m.langTag, percent)
          }
          folded
        >
          <NumberField
            id="secondBelowScale"
            label={m.secondBelowScaleLabel}
            min={0.5}
            max={1.2}
            step={0.05}
            fine={0.01}
            value={style.secondBelowScale}
            onChange={(secondBelowScale) => setStyle({ secondBelowScale })}
            format={percent}
          />
          <NumberField
            id="secondBelowGap"
            label={m.secondBelowGapLabel}
            min={0}
            max={200}
            step={5}
            fine={1}
            value={Math.round(secondBelowGap(style) * 100)}
            onChange={(secondBelowGap) => setStyle({ secondBelowGap })}
          />
          <Toggle id="secondBelowItalic" label={m.italicLabel} checked={style.secondBelowItalic} onChange={(secondBelowItalic) => setStyle({ secondBelowItalic })} />
          <OwnColor id="secondBelowColor" value={style.secondBelowColor} usual="#f0c84b" onChange={(secondBelowColor) => setStyle({ secondBelowColor })} />
        </Section>
      )}

      <Section id="spoken" icon={HighlightIcon} title={m.spokenWordSection} summary={marks.find(([mark]) => mark === style.highlight)?.[1]} folded>
        <Setting id="highlight" label={m.spokenWordAria} also={marks.join(" ")}>
          <div className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <Segments isAlone label={m.spokenWordAria} options={marks} value={style.highlight} onChange={(highlight) => setStyle({ highlight })} />
            </div>
            {style.highlight !== "none" && track !== "original" && <InfoTip text={m.translatedTimingHint} label={m.moreInfo(m.spokenWordSection)} />}
          </div>
          {style.highlight !== "none" && <ColorRow label={m.colorLabel} value={style.highlightColor} onChange={(highlightColor) => setStyle({ highlightColor })} />}
        </Setting>
      </Section>

      <Section id="background" icon={TextBoxIcon} title={m.backgroundSection} summary={style.box ? m.boxTab : m.outlineAndShadow} folded>
        <BackingSettings isApart look={style} onChange={(part) => setStyle(part)} />
      </Section>

      <Section
        id="position"
        icon={GridIcon}
        title={m.positionSection}
        summary={[referencePlace, versePlace, style].filter((p): p is Place => p !== null).map(nameOf).join(" · ")}
        folded={!versePlace && !referencePlace}
      >
        {hasShape && (
          <Row id="shape" label={m.videoShapeLabel}>
            <Segments label={m.videoShapeAria} options={SHAPE_NAMES} value={shape} onChange={setShape} />
          </Row>
        )}
        {((verses && (!referencePlace || hasMeaning || hasSecondMeaning)) || versePlace) && (
          <Toggle id="versesApart" label={m.versesApart} checked={versePlace !== null} onChange={(apart) => setStyle(apart ? takenApart(style) : { versePlace: null })} />
        )}
        {(hasReferences || referencePlace) && (
          <Toggle id="referencesApart" label={m.referencesApart} checked={referencePlace !== null} onChange={(apart) => setStyle(apart ? referenceApart(style) : { referencePlace: null })} />
        )}
        <Setting id="place" label={m.positionSection} also={`${m.widestLineLabel} ${m.resetPosition}`}>
          {referencePlace && <PlaceSettings name={m.referenceLabel} hint={m.positionHint} place={referencePlace} onChange={(part) => setPlace("reference", part)} />}
          {versePlace && <PlaceSettings name={m.ayahLabel} hint={!referencePlace ? m.positionHint : undefined} place={versePlace} onChange={(part) => setPlace("verse", part)} />}
          <PlaceSettings
            {...(versePlace || referencePlace
              ? {
                  name: versePlace
                    ? onlyBelow
                      ? m.ayahMeaning
                      : m.besidesVerses
                    : onlyBelow
                      ? hasMeaning || hasSecondMeaning
                        ? m.ayahAndMeaning
                        : m.ayahLabel
                      : m.besidesReference,
                }
              : { hint: m.positionHint })}
            place={style}
            onChange={(part) => setPlace("rest", part)}
          />
          {isMoved && (
            <Button
              size="sm"
              className="self-start"
              onClick={() =>
                setStyle({
                  x: STYLE_DEFAULTS.x,
                  y: STYLE_DEFAULTS.y,
                  align: STYLE_DEFAULTS.align,
                  width: STYLE_DEFAULTS.width,
                  versePlace: null,
                  referencePlace: null,
                })
              }
            >
              {m.resetPosition}
            </Button>
          )}
        </Setting>
      </Section>

      <Section id="fade" icon={FadeIcon} title={m.fadeSection} summary={style.fadeIn || style.fadeOut ? `${seconds(style.fadeIn)} · ${seconds(style.fadeOut)}` : m.none} folded>
        <Setting id="fade" label={m.fadeSection} also={`${m.fadeInLabel} ${m.fadeOutLabel}`}>
          <Pair>
            <NumberField isAbove label={m.fadeInLabel} min={0} max={2} step={0.1} fine={0.05} value={style.fadeIn} onChange={(fadeIn) => setStyle({ fadeIn })} format={SECONDS} />
            <NumberField isAbove label={m.fadeOutLabel} min={0} max={2} step={0.1} fine={0.05} value={style.fadeOut} onChange={(fadeOut) => setStyle({ fadeOut })} format={SECONDS} />
          </Pair>
        </Setting>
      </Section>

      {recited && <EffectSection />}
    </>
  );
}

/** A color that some of the text has to itself, or not. `usual`: the one it has at first. */
function OwnColor({ id, value, usual, onChange }: { id: SettingId; value: string | null; usual: string; onChange: (color: string | null) => void }) {
  const m = useT();
  return (
    <Setting id={id} label={m.ownColorLabel}>
      <Toggle label={m.ownColorLabel} checked={value !== null} onChange={(own) => onChange(own ? usual : null)} />
      {value !== null && <ColorRow label={m.colorLabel} value={value} onChange={onChange} />}
    </Setting>
  );
}

/** Where the subtitles go at each side of the frame. */
const COLUMNS = { [-1]: { x: 5, align: "left" }, 0: { x: 50, align: "center" }, 1: { x: 95, align: "right" } } as const;
const ROWS = { [-1]: 8, 0: 50, 1: 92 } as const;
const SIDES: readonly Side[] = [-1, 0, 1];

/** At which side of the frame something is, if it's at one. */
const columnOf = ({ x }: Place) => SIDES.find((side) => Math.abs(x - COLUMNS[side].x) < 1);
const rowOf = ({ y }: Place) => SIDES.find((side) => Math.abs(y - ROWS[side]) < 1);

/** Where something is, in words: one of the nine places, or how far it is from the left and the top. */
function nameOf(place: Place): string {
  const [column, row] = [columnOf(place), rowOf(place)];
  return column === undefined || row === undefined ? `${Math.round(place.x)}%, ${Math.round(place.y)}%` : sideName(column, row);
}

/** Where something is, and how wide its lines are. `name`: what it is, if there is more than one. */
function PlaceSettings({ name, hint, place, onChange }: { name?: string; hint?: string; place: Place; onChange: (part: Partial<Place>) => void }) {
  const m = useT();
  return (
    <div role="group" aria-label={name ?? m.positionSection} className="flex flex-col gap-3">
      <Row label={name ?? m.positionSection} hint={hint}>
        <PlaceGrid isOn={(column, row) => columnOf(place) === column && rowOf(place) === row} onPick={(column, row) => onChange({ ...COLUMNS[column], y: ROWS[row] })} />
      </Row>
      <NumberField label={m.widestLineLabel} min={0.3} max={1} step={0.05} fine={0.01} value={place.width / 100} onChange={(width) => onChange({ width: Math.round(width * 100) })} format={percent} />
    </div>
  );
}
