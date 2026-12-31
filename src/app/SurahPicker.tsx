import { cn, Combobox } from "@cloudflare/kumo";
import { SURAH_NAMES } from "../quran/surahs.ts";
import { useT } from "./i18n.ts";

/** Stands for no surah in particular: it is found out which one is recited. */
const ANY = 0;
const SURAHS = SURAH_NAMES.map((_, i) => i + 1);

/** What is typed finds names however their signs are written: "ali imran" is "Ali ‘Imran", and "annaba" "An-Naba’". */
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** One of the surahs, by its name or its number. */
export function SurahPicker({
  value,
  onChange,
  label,
  any = false,
  size = "base",
  disabled,
  className,
}: {
  value: number | undefined;
  onChange: (surah: number | undefined) => void;
  label: string;
  /** It may be left open which one it is. */
  any?: boolean;
  size?: "sm" | "base";
  disabled?: boolean;
  className?: string;
}) {
  const m = useT();
  const nameOf = (surah: number) => (surah === ANY ? m.anySurah : `${surah}. ${SURAH_NAMES[surah - 1]}`);
  return (
    <Combobox
      size={size}
      disabled={disabled}
      autoHighlight
      items={any ? [ANY, ...SURAHS] : SURAHS}
      value={value ?? ANY}
      onValueChange={(surah) => surah !== null && onChange(surah === ANY ? undefined : surah)}
      itemToStringLabel={nameOf}
      filter={(surah: number, query: string) => {
        const wanted = letters(query);
        return /^\d+$/.test(wanted) ? String(surah).startsWith(wanted) && surah !== ANY : letters(nameOf(surah)).includes(wanted);
      }}
    >
      <Combobox.TriggerValue aria-label={label} className={cn("min-w-0", className)}>
        {(surah: number | null) => <span className="truncate">{nameOf(surah ?? ANY)}</span>}
      </Combobox.TriggerValue>
      <Combobox.Content align="end">
        <Combobox.Input placeholder={m.findSurah} aria-label={m.findSurah} />
        <Combobox.Empty>{m.noSurah}</Combobox.Empty>
        <Combobox.List>
          {(surah: number) => (
            <Combobox.Item key={surah} value={surah}>
              {nameOf(surah)}
            </Combobox.Item>
          )}
        </Combobox.List>
      </Combobox.Content>
    </Combobox>
  );
}
