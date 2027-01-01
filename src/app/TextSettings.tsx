import { type KeyboardEvent, useEffect, useRef } from "react";
import { isArabic } from "../pipeline/text.ts";
import { aligned, isPlacedAt, placedAt } from "../scene/drag.ts";
import { LETTER_SIZES, type Lettering } from "../scene/lettering.ts";
import { type Layer, rectOf } from "../scene/scene.ts";
import { setLayer } from "../state/layers.ts";
import { ratioOf } from "../state/scene.ts";
import { useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { ARABIC_FONTS, LATIN_FONTS } from "../style/fonts.ts";
import { pixelsOf, sizeOf } from "../style/style.ts";
import { arranged } from "./arranged.ts";
import { useT } from "./i18n.ts";
import { AlignCenterIcon, AlignLeftIcon, AlignRightIcon, GridIcon, TextBoxIcon } from "./icons.tsx";
import { NumberField, Pair } from "./NumberField.tsx";
import { ColorRow, percent, PlaceGrid, Row, Segments, Toggle } from "./parts.tsx";
import { Section, Setting, useIsGathered } from "./settings.tsx";
import { BackingSettings, FontRow, FontSelect, USUAL_SIZES, WeightSelect } from "./TextParts.tsx";

// The settings of a text that was added to the picture: what it says, its letters, what is behind it, and its place.

interface Props {
  layer: Layer;
  text: Lettering;
}

const LARGE_SIZES = [...USUAL_SIZES, 180, 220, 280, 360];
const ALIGNMENTS = [
  ["left", AlignLeftIcon],
  ["center", AlignCenterIcon],
  ["right", AlignRightIcon],
] as const;

/** The frame, as far as its shape matters. */
const useFrame = () => ({ width: useSession((s) => (s.project ? ratioOf(s.project) : 1)), height: 1 });

const setText = ({ layer, text }: Props, part: Partial<Lettering>) => setLayer(layer.id, { text: { ...text, ...part } }, Object.keys(part).join());

/** What it says, and its letters. */
export function LetterSettings(props: Props) {
  const { layer, text } = props;
  const frame = useFrame();
  const set = (part: Partial<Lettering>) => setText(props, part);
  const m = useT();
  return (
    <>
      <Setting id="textContent" label={m.contentLabel}>
        <Content {...props} />
      </Setting>
      <Setting id="textFont" label={m.fontLabel} also={`${m.weightLabel} ${m.sizeLabel} ${LATIN_FONTS.map(({ name }) => name).join(" ")}`}>
        <FontSelect label={m.fontLabel} fonts={LATIN_FONTS} value={text.font} className="w-full" onChange={(font) => set({ font })} />
        <div className="grid grid-cols-2 gap-2">
          <WeightSelect font={text.font} value={text.weight} className="w-full" onChange={(weight) => set({ weight })} />
          <NumberField isBare label={m.sizeLabel} {...LETTER_SIZES} step={1} usual={LARGE_SIZES} value={pixelsOf(text.size)} onChange={(size) => set({ size: sizeOf(size) })} />
        </div>
      </Setting>
      {isArabic(text.content) && (
        <Setting id="textArabic" label={m.arabicSection} also={`${m.arabicScaleLabel} ${ARABIC_FONTS.map(({ name }) => name).join(" ")}`}>
          <FontRow label={m.arabicFontLabel} fonts={ARABIC_FONTS} value={text.arabicFont} arabic onChange={(arabicFont) => set({ arabicFont })} />
          <NumberField label={m.arabicScaleLabel} min={0.8} max={2.6} step={0.05} fine={0.01} value={text.arabicScale} onChange={(arabicScale) => set({ arabicScale })} format={percent} />
        </Setting>
      )}
      <ColorRow id="textColor" label={m.colorLabel} value={text.color} onChange={(color) => set({ color })} />
      <Setting id="textSpacing" label={m.lineHeightLabel} also={m.letterSpacingLabel}>
        <Pair>
          <NumberField isAbove label={m.lineHeightLabel} min={0.7} max={3} step={0.1} fine={0.05} value={text.lineHeight} onChange={(lineHeight) => set({ lineHeight })} />
          <NumberField isAbove label={m.letterSpacingLabel} min={-0.1} max={0.5} step={0.01} fine={0.005} value={text.letterSpacing / 100} onChange={(spacing) => set({ letterSpacing: Math.round(spacing * 1000) / 10 })} format={SPACING} />
        </Pair>
      </Setting>
      <Row id="textAlign" label={m.alignLabel} also={Object.values(m.aligns).join(" ")}>
        <Segments
          label={m.alignLabel}
          options={ALIGNMENTS.map(([side, Icon]) => [side, <Icon key={side} size={16} />, m.aligns[side]] as const)}
          value={text.align}
          onChange={(align) => setLayer(layer.id, aligned(layer, text, frame, align), "align")}
        />
      </Row>
      <Toggle id="textUppercase" label={m.uppercaseLabel} checked={text.uppercase} onChange={(uppercase) => set({ uppercase })} />
    </>
  );
}

const SPACING = { style: "percent", maximumFractionDigits: 1 } as const;

/** Where a text is written. It is as high as what it says, up to a point. */
function Content({ layer, text }: Props) {
  const field = useRef<HTMLTextAreaElement>(null);
  const isGathered = useIsGathered();
  const isWanted = useStore(arranged, (s) => s.writing === layer.id) && !isGathered;
  const m = useT();
  // Not before the panel has come to rest: it starts at its top.
  useEffect(() => {
    if (!isWanted) return;
    field.current?.focus();
    field.current?.select();
    arranged.set({ writing: null });
  }, [isWanted]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || !(e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey)))) return;
    e.preventDefault();
    // On to where it is on the picture, to move it from there with the arrow keys.
    const grip = document.querySelector<HTMLElement>(`[data-layer="${layer.id}"]`);
    if (grip) grip.focus({ preventScroll: true });
    else e.currentTarget.blur();
  };
  return (
    <textarea
      ref={field}
      aria-label={m.contentLabel}
      placeholder={m.contentHint}
      dir="auto"
      spellCheck={false}
      rows={Math.min(8, Math.max(2, text.content.split("\n").length))}
      className="block max-h-[calc(8lh+1rem)] min-h-[calc(2lh+1rem)] w-full resize-none rounded-lg bg-kumo-control px-3 py-2 leading-normal text-kumo-default ring ring-kumo-line outline-kumo-focus field-sizing-content placeholder:text-kumo-placeholder focus-visible:outline-2"
      style={{ fontFamily: "var(--font-sans), var(--font-arabic)" }}
      value={text.content}
      onChange={(e) => setText({ layer, text }, { content: e.target.value })}
      onKeyDown={onKeyDown}
    />
  );
}

/** What is behind a text, and where it is. */
export function TextPlacement(props: Props) {
  const { layer, text } = props;
  const frame = useFrame();
  const set = (part: Partial<Lettering>) => setText(props, part);
  /** So wide it is now. A little less, and its lines would end elsewhere. */
  const width = Math.min(100, Math.ceil((rectOf(layer, frame).width / frame.width) * 1000 + 1) / 10);
  const m = useT();
  return (
    <>
      <Section id="textBacking" icon={TextBoxIcon} title={m.backgroundSection} summary={text.box ? m.boxTab : m.outlineAndShadow} folded>
        <Setting id="textBacking" label={m.backgroundSection} also={`${m.outlineAndShadow} ${m.boxTab} ${m.paddingLabel} ${m.roundCornersLabel}`}>
          <BackingSettings look={text} onChange={set} />
        </Setting>
      </Section>
      <Section icon={GridIcon} title={m.positionSection}>
        <Setting id="layerPlace" label={m.positionSection}>
          <div className="flex items-start gap-4">
            <PlaceGrid isOn={(column, row) => isPlacedAt(layer, frame, column, row)} onPick={(column, row) => setLayer(layer.id, placedAt(layer, frame, column, row), "x,y")} />
            <p className="text-sm text-pretty text-kumo-subtle">{m.textPlaceHint}</p>
          </div>
        </Setting>
        <Setting id="textWidth" label={m.widthFollows} also={m.textWidthLabel}>
          <Toggle label={m.widthFollows} checked={text.width === null} onChange={(follows) => set({ width: follows ? null : width })} />
          {text.width !== null && (
            <NumberField label={m.textWidthLabel} min={0.05} max={1} step={0.05} fine={0.01} value={text.width / 100} onChange={(width) => set({ width: Math.round(width * 100) })} format={percent} />
          )}
        </Setting>
      </Section>
    </>
  );
}
