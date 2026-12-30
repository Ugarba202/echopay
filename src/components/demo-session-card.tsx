"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Copy, Link2, RotateCcw, Sparkles } from "lucide-react";
import { StatusMessage } from "@/components/status-message";

type DemoSessionCardProps = {
  title: string;
  ready: string;
  started: string;
  startLabel: string;
  resetLabel: string;
  resetHint: string;
  pairLabel: string;
  pairingTitle: string;
  pairingHint: string;
  copyPairing: string;
  copiedPairing: string;
};

export function DemoSessionCard({
  title,
  ready,
  started,
  startLabel,
  resetLabel,
  resetHint,
  pairLabel,
  pairingTitle,
  pairingHint,
  copyPairing,
  copiedPairing,
}: DemoSessionCardProps) {
  const [startedState, setStartedState] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionReference, setSessionReference] = useState<string | null>(null);
  const [pairingToken, setPairingToken] = useState<string | null>(null);
  const [pairingCopied, setPairingCopied] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadSession() {
      try {
        const response = await fetch("/api/v1/demo/session", { cache: "no-store" });
        if (!response.ok || !active) {
          return;
        }
        const payload = (await response.json().catch(() => null)) as
          | { data?: { sessionId?: string } }
          | null;
        if (active && payload?.data?.sessionId) {
          setSessionReference(`EP · ${payload.data.sessionId.slice(0, 4).toUpperCase()} · ACTIVE`);
          setStartedState(true);
        }
      } catch {
        // Leave the card in its ready state if the lookup cannot complete.
      }
    }

    void loadSession();
    return () => {
      active = false;
    };
  }, []);

  async function startSession() {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/v1/demo/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ locale: "en" }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { data?: { sessionId?: string }; error?: { message?: string } }
        | null;

      if (!response.ok || !payload?.data?.sessionId) {
        throw new Error(payload?.error?.message ?? "We could not start the demo session.");
      }

      setSessionReference(`EP · ${payload.data.sessionId.slice(0, 4).toUpperCase()} · ACTIVE`);
      setPairingToken(null);
      setStartedState(true);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "We could not start the demo session.");
    } finally {
      setBusy(false);
    }
  }

  async function resetSession() {
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/v1/demo/reset", { method: "POST" });
      const payload = (await response.json().catch(() => null)) as
        | { data?: { sessionId?: string }; error?: { message?: string } }
        | null;

      if (!response.ok || !payload?.data?.sessionId) {
        throw new Error(payload?.error?.message ?? "We could not reset the demo session.");
      }

      setSessionReference(`EP · ${payload.data.sessionId.slice(0, 4).toUpperCase()} · ACTIVE`);
      setPairingToken(null);
      setStartedState(true);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "We could not reset the demo session.");
    } finally {
      setBusy(false);
    }
  }

  async function createPairingToken() {
    setBusy(true);
    setError(null);
    setPairingCopied(false);

    try {
      const response = await fetch("/api/v1/demo/pairing", { method: "POST" });
      const payload = (await response.json().catch(() => null)) as
        | { data?: { pairingToken?: string }; error?: { message?: string } }
        | null;

      if (!response.ok || !payload?.data?.pairingToken) {
        throw new Error(payload?.error?.message ?? "We could not create an agent pairing code.");
      }

      setPairingToken(payload.data.pairingToken);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "We could not create an agent pairing code.");
    } finally {
      setBusy(false);
    }
  }

  async function copyPairingToken() {
    if (!pairingToken) {
      return;
    }

    try {
      await navigator.clipboard.writeText(pairingToken);
      setPairingCopied(true);
    } catch {
      setError("Copy is unavailable here. Select the pairing code and copy it manually.");
    }
  }

  return (
    <section className="session-card surface" aria-labelledby="session-title" aria-busy={busy}>
      <div className="session-card-topline">
        <span className="icon-orb icon-orb-teal" aria-hidden="true">
          <Sparkles size={20} />
        </span>
        <span className="status-dot-label">
          <span className="status-dot" aria-hidden="true" />
          {startedState ? started : ready}
        </span>
      </div>
      <h2 id="session-title">{title}</h2>
      <p className="muted-copy">{resetHint}</p>
      <div className="session-id-row" aria-label="Synthetic session identifier">
        <span>SESSION</span>
        <strong>{startedState ? sessionReference ?? "EP · ACTIVE" : "EP · READY · NEW"}</strong>
      </div>
      <div className="button-row">
        <button
          className="button button-primary"
          type="button"
          onClick={startSession}
          disabled={startedState || busy}
        >
          <CheckCircle2 aria-hidden="true" size={17} />
          {startLabel}
        </button>
        <button
          className="button button-secondary"
          type="button"
          onClick={resetSession}
          disabled={!startedState || busy}
        >
          <RotateCcw aria-hidden="true" size={16} />
          {resetLabel}
        </button>
        {startedState && (
          <button
            className="button button-secondary"
            type="button"
            onClick={createPairingToken}
            disabled={busy}
          >
            <Link2 aria-hidden="true" size={16} />
            {pairLabel}
          </button>
        )}
      </div>
      {pairingToken && (
        <div className="pairing-code" aria-labelledby="pairing-code-title">
          <div className="pairing-code-heading">
            <span id="pairing-code-title">{pairingTitle}</span>
            <button className="icon-button" type="button" onClick={copyPairingToken}>
              <Copy aria-hidden="true" size={15} />
              {pairingCopied ? copiedPairing : copyPairing}
            </button>
          </div>
          <code>{pairingToken}</code>
          <p>{pairingHint}</p>
        </div>
      )}
      <StatusMessage kind={error ? "error" : startedState ? "success" : "info"}>
        {error ?? (startedState ? started : ready)}
      </StatusMessage>
    </section>
  );
}
