"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Search, ShieldCheck } from "lucide-react";
import { StatusMessage } from "@/components/status-message";

type AgentPortalProps = {
  pairingTitle: string;
  pairingLabel: string;
  pairingPlaceholder: string;
  pair: string;
  pairingRequired: string;
  pairingSuccess: string;
  referenceLabel: string;
  referencePlaceholder: string;
  find: string;
  referenceRequired: string;
  shellNotice: string;
};

export function AgentPortal({
  pairingTitle,
  pairingLabel,
  pairingPlaceholder,
  pair,
  pairingRequired,
  pairingSuccess,
  referenceLabel,
  referencePlaceholder,
  find,
  referenceRequired,
  shellNotice,
}: AgentPortalProps) {
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState(shellNotice);
  const [error, setError] = useState(false);
  const [pairingCode, setPairingCode] = useState("");
  const [pairingMessage, setPairingMessage] = useState(pairingRequired);
  const [pairingError, setPairingError] = useState(false);
  const [pairingBusy, setPairingBusy] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadAgentSession() {
      try {
        const response = await fetch("/api/v1/demo/session?role=agent", { cache: "no-store" });
        if (!response.ok || !active) {
          return;
        }
        const payload = (await response.json().catch(() => null)) as
          | { data?: { sessionId?: string; role?: string } }
          | null;
        if (active && payload?.data?.sessionId && payload.data.role === "agent") {
          setPairingError(false);
          setPairingMessage(pairingSuccess);
        }
      } catch {
        // Keep the default pairing prompt if the session check fails.
      }
    }

    void loadAgentSession();
    return () => {
      active = false;
    };
  }, [pairingSuccess]);

  async function handlePairing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pairingCode.trim()) {
      setPairingError(true);
      setPairingMessage(pairingRequired);
      return;
    }

    setPairingBusy(true);
    setPairingError(false);
    try {
      const response = await fetch("/api/v1/demo/pairing/redeem", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pairingToken: pairingCode.trim() }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { error?: { message?: string } }
        | null;
      if (!response.ok) {
        throw new Error(payload?.error?.message ?? pairingRequired);
      }
      setPairingMessage(pairingSuccess);
      setPairingCode("");
    } catch (caughtError) {
      setPairingError(true);
      setPairingMessage(caughtError instanceof Error ? caughtError.message : pairingRequired);
    } finally {
      setPairingBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reference.trim()) {
      setError(true);
      setMessage(referenceRequired);
      return;
    }
    setError(false);
    setMessage(shellNotice);
  }

  return (
    <section className="surface agent-form-card" aria-labelledby="agent-form-title">
      <div className="card-heading-row">
        <div>
          <p className="eyebrow">Reference lookup</p>
          <h2 id="agent-form-title">Find a customer intent</h2>
        </div>
        <span className="icon-orb icon-orb-sand" aria-hidden="true">
          <Search size={20} />
        </span>
      </div>
      <div className="pairing-form">
        <h3>{pairingTitle}</h3>
        <form onSubmit={handlePairing} noValidate>
          <label htmlFor="pairing-token">{pairingLabel}</label>
          <div className="input-action-row">
            <input
              id="pairing-token"
              name="pairingToken"
              value={pairingCode}
              onChange={(event) => {
                setPairingCode(event.target.value);
                setPairingError(false);
              }}
              placeholder={pairingPlaceholder}
              autoComplete="off"
              aria-invalid={pairingError}
            />
            <button className="button button-secondary" type="submit" disabled={pairingBusy}>
              {pair}
            </button>
          </div>
        </form>
        <StatusMessage kind={pairingError ? "error" : "info"}>{pairingMessage}</StatusMessage>
      </div>
      <form onSubmit={handleSubmit} noValidate>
        <label htmlFor="reference">{referenceLabel}</label>
        <div className="input-action-row">
          <input
            id="reference"
            name="reference"
            value={reference}
            onChange={(event) => {
              setReference(event.target.value);
              setError(false);
            }}
            placeholder={referencePlaceholder}
            autoComplete="off"
            aria-invalid={error}
            aria-describedby="reference-help"
          />
          <button className="button button-primary" type="submit">
            <Search aria-hidden="true" size={17} />
            {find}
          </button>
        </div>
        <p className="field-help" id="reference-help">
          References in this shell are synthetic and cannot access a real customer.
        </p>
      </form>
      <StatusMessage kind={error ? "error" : "info"}>{message}</StatusMessage>
      <div className="permission-callout">
        <ShieldCheck aria-hidden="true" size={18} />
        <span>Agent actions remain scoped to the assigned EchoPay session.</span>
      </div>
    </section>
  );
}
