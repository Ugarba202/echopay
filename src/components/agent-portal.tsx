"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { Search, ShieldCheck } from "lucide-react";
import { StatusMessage } from "@/components/status-message";

type AgentPortalProps = {
  referenceLabel: string;
  referencePlaceholder: string;
  find: string;
  referenceRequired: string;
  shellNotice: string;
};

export function AgentPortal({
  referenceLabel,
  referencePlaceholder,
  find,
  referenceRequired,
  shellNotice,
}: AgentPortalProps) {
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState(shellNotice);
  const [error, setError] = useState(false);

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
