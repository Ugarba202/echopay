"use client";

import { useState } from "react";
import { CheckCircle2, RotateCcw, Sparkles } from "lucide-react";
import { StatusMessage } from "@/components/status-message";

type DemoSessionCardProps = {
  title: string;
  ready: string;
  started: string;
  startLabel: string;
  resetLabel: string;
  resetHint: string;
};

export function DemoSessionCard({
  title,
  ready,
  started,
  startLabel,
  resetLabel,
  resetHint,
}: DemoSessionCardProps) {
  const [startedState, setStartedState] = useState(false);

  return (
    <section className="session-card surface" aria-labelledby="session-title">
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
        <strong>{startedState ? "EP · 4F8A · ACTIVE" : "EP · READY · NEW"}</strong>
      </div>
      <div className="button-row">
        <button
          className="button button-primary"
          type="button"
          onClick={() => setStartedState(true)}
          disabled={startedState}
        >
          <CheckCircle2 aria-hidden="true" size={17} />
          {startLabel}
        </button>
        <button
          className="button button-secondary"
          type="button"
          onClick={() => setStartedState(false)}
          disabled={!startedState}
        >
          <RotateCcw aria-hidden="true" size={16} />
          {resetLabel}
        </button>
      </div>
      <StatusMessage kind={startedState ? "success" : "info"}>
        {startedState ? started : ready}
      </StatusMessage>
    </section>
  );
}
