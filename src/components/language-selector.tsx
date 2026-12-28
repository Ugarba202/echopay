"use client";

import { useState } from "react";

type LanguageSelectorProps = {
  label: string;
  englishLabel: string;
  hausaLabel: string;
  statusMessage: string;
};

export function LanguageSelector({
  label,
  englishLabel,
  hausaLabel,
  statusMessage,
}: LanguageSelectorProps) {
  const [language, setLanguage] = useState("en");
  const [announcement, setAnnouncement] = useState("");

  return (
    <div className="setting-control">
      <label htmlFor="language-select">{label}</label>
      <select
        id="language-select"
        value={language}
        onChange={(event) => {
          setLanguage(event.target.value);
          setAnnouncement(statusMessage);
        }}
      >
        <option value="en">{englishLabel}</option>
        <option value="ha">{hausaLabel}</option>
      </select>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}
