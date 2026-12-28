"use client";

import { useState } from "react";
import { Delete, Headphones, PhoneCall, PhoneOff, Repeat2 } from "lucide-react";
import { StatusMessage } from "@/components/status-message";

type VoiceSimulatorProps = {
  inbound: string;
  outbound: string;
  transcriptTitle: string;
  transcript: string;
  keypadTitle: string;
  keypadHint: string;
  repeat: string;
  cancel: string;
  simulatorStatus: string;
};

export function VoiceSimulator(props: VoiceSimulatorProps) {
  const [mode, setMode] = useState<"inbound" | "outbound">("inbound");
  const [digits, setDigits] = useState("");
  const [status, setStatus] = useState(props.simulatorStatus);

  function pressDigit(digit: string) {
    setDigits((current) => `${current}${digit}`.slice(-12));
    setStatus(`Key ${digit} selected. ${props.simulatorStatus}`);
  }

  function clearDigits() {
    setDigits("");
    setStatus(props.simulatorStatus);
  }

  return (
    <section className="voice-console" aria-labelledby="voice-console-title">
      <div className="voice-console-header">
        <div>
          <p className="eyebrow">EchoPay IVR</p>
          <h2 id="voice-console-title">{mode === "inbound" ? props.inbound : props.outbound}</h2>
        </div>
        <span className="live-pill"><span aria-hidden="true" /> SIMULATOR</span>
      </div>
      <div className="voice-mode-tabs" role="tablist" aria-label="Call mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "inbound"}
          className={mode === "inbound" ? "active" : ""}
          onClick={() => setMode("inbound")}
        >
          <PhoneCall aria-hidden="true" size={16} />
          {props.inbound}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "outbound"}
          className={mode === "outbound" ? "active" : ""}
          onClick={() => setMode("outbound")}
        >
          <Headphones aria-hidden="true" size={16} />
          {props.outbound}
        </button>
      </div>
      <div className="voice-console-grid">
        <div className="transcript-panel" aria-live="polite">
          <div className="panel-label"><span>{props.transcriptTitle}</span><span className="wave-bars" aria-hidden="true"><i /><i /><i /><i /></span></div>
          <p>{props.transcript}</p>
          <div className="voice-call-actions">
            <button className="button button-on-dark" type="button" onClick={() => setStatus(props.simulatorStatus)}>
              <Repeat2 aria-hidden="true" size={16} />
              {props.repeat}
            </button>
            <button className="button button-danger" type="button" onClick={clearDigits}>
              <PhoneOff aria-hidden="true" size={16} />
              {props.cancel}
            </button>
          </div>
        </div>
        <div className="keypad-panel">
          <div className="panel-label"><span>{props.keypadTitle}</span><span className="keypad-digits" aria-live="polite">{digits || "—"}</span></div>
          <p className="keypad-hint">{props.keypadHint}</p>
          <div className="keypad-grid" aria-label={props.keypadTitle}>
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"].map((digit) => (
              <button key={digit} type="button" onClick={() => pressDigit(digit)} aria-label={`Key ${digit}`}>
                {digit}
              </button>
            ))}
          </div>
          <button className="keypad-delete" type="button" onClick={clearDigits} aria-label="Clear keypad input">
            <Delete aria-hidden="true" size={17} />
          </button>
        </div>
      </div>
      <StatusMessage>{status}</StatusMessage>
    </section>
  );
}
