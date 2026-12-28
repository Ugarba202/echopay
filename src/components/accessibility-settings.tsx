"use client";

import { useState } from "react";
import { Headphones, VolumeX } from "lucide-react";
import { LanguageSelector } from "@/components/language-selector";

type AccessibilitySettingsProps = {
  title: string;
  language: string;
  languageStatus: string;
  english: string;
  hausa: string;
  audio: string;
  audioOn: string;
  audioOff: string;
  audioStatus: string;
};

export function AccessibilitySettings({
  title,
  language,
  languageStatus,
  english,
  hausa,
  audio,
  audioOn,
  audioOff,
  audioStatus,
}: AccessibilitySettingsProps) {
  const [audioEnabled, setAudioEnabled] = useState(false);

  return (
    <section className="surface settings-card" id="settings" aria-labelledby="settings-title">
      <div>
        <p className="eyebrow">Access preferences</p>
        <h2 id="settings-title">{title}</h2>
      </div>
      <div className="settings-grid">
        <LanguageSelector
          label={language}
          englishLabel={english}
          hausaLabel={hausa}
          statusMessage={languageStatus}
        />
        <div className="setting-control">
          <span className="setting-label">{audio}</span>
          <button
            className={`toggle-button ${audioEnabled ? "toggle-on" : ""}`}
            type="button"
            aria-pressed={audioEnabled}
            onClick={() => setAudioEnabled((current) => !current)}
          >
            {audioEnabled ? (
              <Headphones aria-hidden="true" size={17} />
            ) : (
              <VolumeX aria-hidden="true" size={17} />
            )}
            {audioEnabled ? audioOn : audioOff}
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {audioStatus}
          </span>
        </div>
      </div>
    </section>
  );
}
