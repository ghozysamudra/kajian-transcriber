import { EFFECT_KINDS, NO_EFFECT } from "../media/effect.ts";
import { setEffect, useSession } from "../state/session.ts";
import { useT } from "./i18n.ts";
import { AudioIcon } from "./icons.tsx";
import { NumberField } from "./NumberField.tsx";
import { percent, Segments } from "./parts.tsx";
import { Section, Setting } from "./settings.tsx";

/** What a recitation sounds like: as it was recorded, or as if that was in a studio or a mosque. */
export function EffectSection() {
  const { kind, amount } = useSession((s) => s.project?.effect ?? NO_EFFECT);
  const m = useT();
  return (
    <Section id="effect" icon={AudioIcon} title={m.effectSection} summary={m.effects[kind]} folded>
      <Setting id="effect" label={m.effectLabel} also={Object.values(m.effects).join(" ")}>
        <Segments isAlone label={m.effectLabel} options={EFFECT_KINDS.map((kind) => [kind, m.effects[kind]] as const)} value={kind} onChange={(kind) => setEffect({ kind })} />
        {kind !== "none" && <NumberField label={m.effectAmount} min={0.05} max={1} step={0.05} fine={0.01} value={amount} onChange={(amount) => setEffect({ amount })} format={percent} />}
        <p className="text-sm text-pretty text-kumo-subtle">{m.effectHint}</p>
      </Setting>
    </Section>
  );
}
