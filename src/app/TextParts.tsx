import { cn, Select } from "@cloudflare/kumo";
import type { ReactNode } from "react";
import { arabicFont, type Font, latinFont, nearestWeight } from "../style/fonts.ts";
import type { SubtitleStyle } from "../style/style.ts";
import { type SettingId, useT } from "./i18n.ts";
import { NumberField, Pair } from "./NumberField.tsx";
import { ColorRow, FOR_FINGERS, percent, Row, Segments } from "./parts.tsx";
import { Setting } from "./settings.tsx";

// What the subtitles and the texts that are added to the picture have in common, to choose how they look.

/** Font sizes, as they are to pick from in most apps. */
export const USUAL_SIZES = [24, 28, 32, 36, 42, 48, 56, 64, 72, 80, 88, 96, 104, 120, 144];

interface FontProps {
  label: string;
  fonts: readonly Font[];
  value: string;
  arabic?: boolean;
  onChange: (name: string) => void;
}

/** A list of fonts, each written in itself. */
export function FontSelect({ label, fonts, value, arabic, className, onChange }: FontProps & { className?: string }) {
  const own = arabic ? arabicFont(value) : latinFont(value);
  return (
    <Select
      aria-label={label}
      size="sm"
      className={cn(FOR_FINGERS, className)}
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
  );
}

export const FontRow = ({ id, also, hint, ...font }: FontProps & { id?: SettingId; also?: string; hint?: ReactNode }) => (
  <Row id={id} label={font.label} also={also ?? font.fonts.map(({ name }) => name).join(" ")} hint={hint}>
    <FontSelect {...font} className="w-40" />
  </Row>
);

/** How thick the letters of a font are, as far as it has them. */
export function WeightSelect({ font, value, className, onChange }: { font: string; value: number; className?: string; onChange: (weight: number) => void }) {
  const own = latinFont(font);
  const m = useT();
  return (
    <Select
      aria-label={m.weightLabel}
      size="sm"
      className={cn(FOR_FINGERS, className)}
      items={Object.fromEntries(own.weights.map((w) => [w, m.weights[w]]))}
      value={String(nearestWeight(own, value))}
      onValueChange={(weight) => onChange(Number(weight))}
    />
  );
}

type Backing = Pick<SubtitleStyle, "outline" | "outlineColor" | "shadow" | "box" | "boxColor" | "boxOpacity" | "boxRadius" | "boxPadX" | "boxPadY">;

interface BackingProps {
  look: Backing;
  onChange: (part: Partial<Backing>) => void;
  /** They are settings one by one, and not together one of a layer. */
  isApart?: boolean;
}

/** What sets text off from the picture: a line around its letters and a shadow, or a box. */
export function BackingSettings({ look, onChange, isApart = false }: BackingProps) {
  const m = useT();
  const own = (id: SettingId) => (isApart ? id : undefined);
  return (
    <>
      <Own id={own("textBackground")} label={m.backgroundAria} also={`${m.outlineAndShadow} ${m.boxTab}`}>
        <Segments
          isAlone
          label={m.backgroundAria}
          options={[
            ["edge", m.outlineAndShadow],
            ["box", m.boxTab],
          ]}
          value={look.box ? "box" : "edge"}
          onChange={(value) => onChange({ box: value === "box" })}
        />
      </Own>
      {look.box ? (
        <>
          <ColorRow id={own("boxColor")} label={m.colorLabel} value={look.boxColor} onChange={(boxColor) => onChange({ boxColor })} />
          <NumberField id={own("boxOpacity")} label={m.opacityLabel} min={0.1} max={1} step={0.05} fine={0.01} value={look.boxOpacity} onChange={(boxOpacity) => onChange({ boxOpacity })} format={percent} />
          <NumberField id={own("boxRadius")} label={m.roundCornersLabel} min={0} max={80} step={2} fine={1} value={look.boxRadius} onChange={(boxRadius) => onChange({ boxRadius })} />
          <Own id={own("boxPadding")} label={m.paddingLabel} also={`${m.paddingXLabel} ${m.paddingYLabel}`}>
            <Pair>
              <NumberField isAbove label={m.paddingXLabel} min={0} max={200} step={5} fine={1} value={look.boxPadX} onChange={(boxPadX) => onChange({ boxPadX })} />
              <NumberField isAbove label={m.paddingYLabel} min={0} max={200} step={5} fine={1} value={look.boxPadY} onChange={(boxPadY) => onChange({ boxPadY })} />
            </Pair>
          </Own>
        </>
      ) : (
        <>
          <Own id={own("outline")} label={m.outlineLabel} also={m.outlineColorLabel}>
            <NumberField label={m.outlineLabel} min={0} max={24} step={1} value={look.outline} onChange={(outline) => onChange({ outline })} />
            {look.outline > 0 && <ColorRow label={m.outlineColorLabel} value={look.outlineColor} onChange={(outlineColor) => onChange({ outlineColor })} />}
          </Own>
          <NumberField id={own("shadow")} label={m.shadowLabel} min={0} max={100} step={5} fine={1} value={look.shadow} onChange={(shadow) => onChange({ shadow })} />
        </>
      )}
    </>
  );
}

/** A setting, or only a part of one. */
const Own = ({ id, children, ...named }: { id?: SettingId; label: string; also: string; children: ReactNode }) =>
  id ? (
    <Setting id={id} {...named}>
      {children}
    </Setting>
  ) : (
    children
  );
