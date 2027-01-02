import { EFFECT_KINDS, NO_EFFECT } from "../media/effect.ts";
import { setEffect, useSession } from "../state/session.ts";
import { useT } from "./i18n.ts";
import { AudioIcon } from "./icons.tsx";
import { NumberField } from "./NumberField.tsx";
import { InfoTip, percent, Segments } from "./parts.tsx";
import { Section, Setting } from "./settings.tsx";

/** What a recitation sounds like: as it was recorded, or as if that was in a studio or a mosque. */
export function EffectSection() {
  const { kind, amount } = useSession((s) => s.project?.effect ?? NO_EFFECT);
  const m = useT();
  return (
    <Section id="effect" icon={AudioIcon} title={m.effectSection} summary={m.effects[kind]} folded>
      <Setting id="effect" label={m.effectLabel} also={Object.values(m.effects).join(" ")}>
        <div className="flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <Segments isAlone label={m.effectLabel} options={EFFECT_KINDS.map((kind) => [kind, m.effects[kind]] as const)} value={kind} onChange={(kind) => setEffect({ kind })} />
          </div>
          <InfoTip text={m.effectHint} label={m.moreInfo(m.effectLabel)} />
        </div>
        {kind !== "none" && <NumberField label={m.effectAmount} min={0.05} max={1} step={0.05} fine={0.01} value={amount} onChange={(amount) => setEffect({ amount })} format={percent} />}
      </Setting>
    </Section>
  );
}
