import { Button, Dialog, Input, LinkButton, Select } from "@cloudflare/kumo";
import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { LANGS, type Lang } from "../pipeline/types.ts";
import { secondTrackOf } from "../state/cues.ts";
import { deleteTranslation, session, setBilingual, type StartTranslationOptions, startTranslation, useSession } from "../state/session.ts";
import {
  AI_STUDIO_KEY_URL,
  clearGeminiApiKey,
  GEMINI_MODELS,
  loadTranslateConfig,
  saveTranslateConfig,
  suggestedTargetLang,
} from "../translate/config.ts";
import { GeminiError, type GeminiErrorCode, testGeminiKey } from "../translate/gemini.ts";
import { previewTranslationWork } from "../translate/translate.ts";
import { type Messages, t, useT } from "./i18n.ts";
import { CaretRightIcon, CheckCircleIcon, ExternalIcon, EyeIcon, EyeSlashIcon, KeyIcon, TrashIcon, WarningIcon } from "./icons.tsx";
import { Row, Segments, Toggle, toasts, undoable } from "./parts.tsx";

export function formatGeminiError(code: GeminiErrorCode, fallback: string, m: Messages): string {
  switch (code) {
    case "invalid_key":
      return m.geminiErrInvalidKey;
    case "rate_limit":
      return m.geminiErrRateLimit;
    case "model_unavailable":
      return m.geminiErrModel;
    case "blocked":
      return m.geminiErrBlocked;
    case "network":
      return m.geminiErrNetwork;
    case "bad_response":
      return m.geminiErrBadResponse;
    default:
      return fallback;
  }
}

export function runTranslationWithToast(options: StartTranslationOptions) {
  const chosenLang = options.targetLang;
  return startTranslation(options).then((result) => {
    if (!result) return null;
    const messages = t();
    toasts.add({
      title: messages.translateDoneToast(messages.langs[chosenLang]),
      description:
        result.translatedCount === 0 && result.cachedCount === 0
          ? messages.translateWorkAlreadyTarget(messages.langs[chosenLang])
          : messages.translateDoneDetail(result.translatedCount, result.cachedCount),
      actions: secondTrackOf(session.get().project) ? undefined : [{ children: messages.showBoth, size: "sm", variant: "secondary", onClick: () => setBilingual(true) }],
    });
    return result;
  });
}

/** Dialog to configure a BYOK free Gemini API key (with step-by-step tutorial) and start subtitle translation. */
export function TranslateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const project = useSession((s) => s.project);
  const translating = useSession((s) => s.translation !== null);
  const m = useT();

  const keyInputId = useId();
  const keyHelpId = useId();
  const keyErrorId = useId();
  const glossaryId = useId();
  const keyInputRef = useRef<HTMLInputElement>(null);
  const testAbort = useRef<AbortController | null>(null);

  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState<string>(GEMINI_MODELS[0].id);
  const [targetLang, setTargetLang] = useState<Lang>("id");
  const [glossary, setGlossary] = useState("");
  const [force, setForce] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [testState, setTestState] = useState<"idle" | "testing" | "ok" | "error">("idle");
  const [testMessage, setTestMessage] = useState<string | null>(null);

  // Sync saved preferences when the dialog opens.
  useEffect(() => {
    if (!open || !project) return;
    const saved = loadTranslateConfig();
    setApiKey(saved.apiKey);
    setShowKey(false);
    setModel(saved.model);
    setTargetLang(suggestedTargetLang(project.words, saved.targetLang));
    setGlossary(saved.glossary);
    setForce(false);
    setTutorialOpen(!saved.apiKey);
    setKeyError(null);
    setTestState("idle");
    setTestMessage(null);
  }, [open, project?.id]);

  // Cancel any in-flight key test if the dialog closes.
  useEffect(() => {
    if (!open) testAbort.current?.abort();
  }, [open]);

  const existingTrack = project?.translations?.[targetLang];
  const work = useMemo(() => {
    if (!project) return { total: 0, pending: 0, cached: 0, passthrough: 0 };
    return previewTranslationWork(project.words, targetLang, existingTrack?.cache, glossary);
  }, [project, targetLang, existingTrack?.cache, glossary]);

  if (!project) return null;

  const effectivePending = force ? work.total - work.passthrough : work.pending;
  const allAlreadyTarget = work.total > 0 && work.passthrough === work.total;
  const upToDate = Boolean(existingTrack) && !force && work.pending === 0 && !allAlreadyTarget;

  const workSummary = allAlreadyTarget
    ? m.translateWorkAlreadyTarget(m.langs[targetLang])
    : upToDate
      ? m.translateWorkUpToDate
      : existingTrack && !force && work.cached > 0
        ? m.translateWorkIncremental(work.pending, work.cached)
        : m.translateWorkAllNew(effectivePending, work.passthrough);

  const runTest = async () => {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      setKeyError(m.translateApiKeyRequired);
      keyInputRef.current?.focus();
      return;
    }
    setKeyError(null);
    setTestState("testing");
    setTestMessage(null);
    testAbort.current?.abort();
    const controller = new AbortController();
    testAbort.current = controller;
    try {
      await testGeminiKey(trimmed, model, controller.signal);
      if (controller.signal.aborted) return;
      saveTranslateConfig({ apiKey: trimmed, model });
      setTestState("ok");
      setTestMessage(m.translateKeyValid);
    } catch (error) {
      if (controller.signal.aborted) return;
      const msg =
        error instanceof GeminiError
          ? formatGeminiError(error.code, error.message, t())
          : error instanceof Error
            ? error.message
            : String(error);
      setTestState("error");
      setTestMessage(msg);
    }
  };

  const clearKey = () => {
    clearGeminiApiKey();
    setApiKey("");
    setKeyError(null);
    setTestState("idle");
    setTestMessage(null);
    setTutorialOpen(true);
    keyInputRef.current?.focus();
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = apiKey.trim();
    if (!trimmed) {
      setKeyError(m.translateApiKeyRequired);
      keyInputRef.current?.focus();
      return;
    }
    saveTranslateConfig({ apiKey: trimmed, model, targetLang, glossary });
    onOpenChange(false);
    void runTranslationWithToast({ targetLang, apiKey: trimmed, model, glossary, force });
  };

  const onDeleteTrack = () => {
    deleteTranslation(targetLang);
    undoable(m.translateDeletedToast(m.langs[targetLang]));
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog size="base" className="max-h-[90dvh] overflow-y-auto overscroll-contain p-6">
        <Dialog.Title className="text-lg font-semibold">{m.translateTitle}</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm text-pretty text-kumo-subtle">{m.translateDesc}</Dialog.Description>

        <form className="mt-5 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
          <Row label={m.translateTargetLabel}>
            <Segments
              label={m.translateTargetAria}
              options={LANGS.map((lang) => [lang, m.langs[lang]])}
              value={targetLang}
              onChange={(lang) => {
                setTargetLang(lang);
                setForce(false);
              }}
            />
          </Row>

          <Row label={m.translateModelLabel}>
            <Select
              aria-label={m.translateModelLabel}
              size="sm"
              className="w-60 max-w-full shrink-0"
              value={model}
              items={Object.fromEntries(
                GEMINI_MODELS.map((item) => [
                  item.id,
                  <span key={item.id} className="flex min-w-0 items-center justify-between gap-2">
                    <span className="truncate">{item.label}</span>
                    <span className="shrink-0 text-xs text-kumo-subtle">{m.translateModelTiers[item.tier]}</span>
                  </span>,
                ]),
              )}
              onValueChange={(value) => {
                if (!value) return;
                setModel(value);
                setTestState("idle");
                setTestMessage(null);
              }}
            />
          </Row>

          {/* API Key input with accessible show/hide toggle + live test button */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={keyInputId} className="text-sm font-medium text-kumo-strong">
                {m.translateApiKeyLabel}
              </label>
              <div className="flex items-center gap-1">
                {apiKey.trim() && (
                  <Button type="button" size="xs" variant="ghost" onClick={clearKey}>
                    {m.translateClearKey}
                  </Button>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={testState === "testing"}
                  onClick={() => void runTest()}
                >
                  {testState === "testing" ? m.translateTestingKey : m.translateTestKey}
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <Input
                  ref={keyInputRef}
                  id={keyInputId}
                  name="geminiApiKey"
                  type={showKey ? "text" : "password"}
                  className="w-full pe-9 font-mono text-base sm:text-sm"
                  placeholder={m.translateApiKeyPlaceholder}
                  value={apiKey}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="done"
                  aria-invalid={keyError ? "true" : undefined}
                  aria-describedby={keyError ? `${keyErrorId} ${keyHelpId}` : keyHelpId}
                  onChange={(e) => {
                    setApiKey(e.target.value);
                    if (keyError) setKeyError(null);
                    if (testState !== "idle") {
                      setTestState("idle");
                      setTestMessage(null);
                    }
                  }}
                />
                <button
                  type="button"
                  aria-pressed={showKey}
                  aria-label={showKey ? m.translateHideKey : m.translateShowKey}
                  className="absolute inset-y-0 end-1 my-auto grid size-7 cursor-pointer place-items-center rounded text-kumo-subtle outline-kumo-focus hover:text-kumo-default focus-visible:outline-2"
                  onClick={() => setShowKey((v) => !v)}
                >
                  {showKey ? <EyeSlashIcon size={16} aria-hidden /> : <EyeIcon size={16} aria-hidden />}
                </button>
              </div>
            </div>

            {keyError && (
              <p id={keyErrorId} role="alert" className="text-xs text-kumo-danger">
                {keyError}
              </p>
            )}

            {testMessage && (
              <p
                role="status"
                aria-live="polite"
                className={
                  testState === "ok"
                    ? "flex items-center gap-1.5 text-xs text-kumo-success"
                    : "flex items-center gap-1.5 text-xs text-kumo-danger"
                }
              >
                {testState === "ok" ? (
                  <CheckCircleIcon size={14} filled className="shrink-0" aria-hidden />
                ) : (
                  <WarningIcon size={14} filled className="shrink-0" aria-hidden />
                )}
                <span>{testMessage}</span>
              </p>
            )}

            <p id={keyHelpId} className="text-xs text-kumo-subtle">
              {m.translateApiKeySavedHint}
            </p>
          </div>

          {/* Step-by-step free Gemini API key tutorial using native <details> */}
          <details
            className="guide-details rounded-lg bg-kumo-tint ring ring-kumo-hairline"
            open={tutorialOpen}
            onToggle={(e) => setTutorialOpen(e.currentTarget.open)}
          >
            <summary className="flex cursor-pointer items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-kumo-strong select-none outline-kumo-focus focus-visible:rounded-lg focus-visible:outline-2">
              <CaretRightIcon size={14} className="guide-chevron shrink-0 text-kumo-subtle" aria-hidden />
              <KeyIcon size={15} className="shrink-0 text-kumo-brand" aria-hidden />
              <span>{m.translateTutorialSummary}</span>
            </summary>
            <div className="flex flex-col gap-3 border-t border-kumo-hairline px-3.5 py-3 text-xs leading-relaxed text-kumo-subtle">
              <ol className="flex list-decimal flex-col gap-1.5 ps-4 text-kumo-default">
                {m.translateTutorialSteps.map((step, idx) => (
                  <li key={idx} className="text-pretty">
                    {step}
                  </li>
                ))}
              </ol>
              <div className="flex items-center justify-between gap-2">
                <LinkButton
                  href={AI_STUDIO_KEY_URL}
                  external
                  size="sm"
                  variant="secondary"
                  icon={ExternalIcon}
                >
                  {m.translateTutorialOpenStudio}
                </LinkButton>
              </div>
              <p className="text-pretty text-kumo-subtle">{m.translateTutorialFreeNote}</p>
            </div>
          </details>

          {/* Optional context/glossary note */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={glossaryId} className="text-sm font-medium text-kumo-strong">
              {m.translateGlossaryLabel}
            </label>
            <Input
              id={glossaryId}
              name="glossary"
              size="sm"
              className="w-full"
              placeholder={m.translateGlossaryPlaceholder}
              value={glossary}
              onChange={(e) => setGlossary(e.target.value)}
            />
          </div>

          {existingTrack && !allAlreadyTarget && (
            <Toggle label={m.translateForceLabel} checked={force} onChange={setForce} />
          )}

          <p className="text-xs text-pretty text-kumo-subtle">{workSummary}</p>

          <div className="mt-2 flex flex-wrap-reverse items-center justify-between gap-2">
            {existingTrack && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                icon={TrashIcon}
                aria-label={m.translateDeleteTrack(m.langs[targetLang])}
                onClick={onDeleteTrack}
              >
                {m.translateDeleteBtn}
              </Button>
            )}
            <div className="ms-auto flex shrink-0 items-center gap-2">
              <Dialog.Close render={<Button type="button" variant="secondary">{m.close}</Button>} />
              <Button type="submit" variant="primary" disabled={translating || allAlreadyTarget || upToDate}>
                {existingTrack && !force ? m.translateUpdateBtn : m.translateStartBtn}
              </Button>
            </div>
          </div>
        </form>
      </Dialog>
    </Dialog.Root>
  );
}
