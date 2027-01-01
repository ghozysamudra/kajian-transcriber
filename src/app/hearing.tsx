import { Checkbox, Tabs } from "@cloudflare/kumo";
import { useEffect, useState } from "react";
import { modelsFor } from "../asr/transcribe.ts";
import { missingBytes } from "../models/models.ts";
import { LANGS, type Lang } from "../pipeline/types.ts";
import { useT } from "./i18n.ts";
import { megabytes, Row } from "./parts.tsx";

// What is chosen before a recording is heard, for the first time or again.

export const ARABIC: Lang[] = ["ar"];

export function LanguagePicker({ value, onChange }: { value: Lang[]; onChange: (langs: Lang[]) => void }) {
  const m = useT();
  return (
    <Checkbox.Group
      legend={m.languagesLegend}
      orientation="horizontal"
      className="[&>div]:gap-x-5"
      value={value}
      onValueChange={(chosen) => onChange(LANGS.filter((l) => chosen.includes(l)))}
    >
      {LANGS.map((lang) => (
        <Checkbox.Item key={lang} value={lang} label={m.langs[lang]} />
      ))}
    </Checkbox.Group>
  );
}

export function SpeedPicker({ fast, onChange }: { fast: boolean; onChange: (fast: boolean) => void }) {
  const m = useT();
  return (
    <Row label={m.transcribeModeLabel}>
      <Tabs
        size="sm"
        aria-label={m.transcribeModeAria}
        tabs={[
          { value: "accurate", label: m.transcribeModeAccurate },
          { value: "fast", label: m.transcribeModeFast },
        ]}
        value={fast ? "fast" : "accurate"}
        onValueChange={(value) => onChange(value === "fast")}
      />
    </Row>
  );
}

/** What is downloaded before these languages can be transcribed; empty while that is being looked up. */
export function useModelNote(langs: Lang[], recited: boolean): string {
  const [missing, setMissing] = useState<number | null>(null);
  const m = useT();
  useEffect(() => {
    let current = true;
    missingBytes(modelsFor(langs, recited)).then(
      (n) => current && setMissing(n),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [langs, recited]);
  if (missing === null) return "";
  return missing > 0 ? m.modelsDownloadOnce(megabytes(missing)) : m.modelsReady;
}
