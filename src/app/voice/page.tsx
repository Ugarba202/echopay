import type { Metadata } from "next";
import { PhoneCall, ShieldAlert } from "lucide-react";
import { StatusMessage } from "@/components/status-message";
import { SiteFrame } from "@/components/site-frame";
import { VoiceSimulator } from "@/components/voice-simulator";
import { getDictionary } from "@/lib/i18n";

export const metadata: Metadata = { title: "Voice simulator" };

export default function VoicePage() {
  const copy = getDictionary();
  return (
    <SiteFrame copy={copy} current="voice">
      <section className="page-hero"><div className="container narrow-container"><div className="page-icon"><PhoneCall aria-hidden="true" size={22} /></div><p className="eyebrow">{copy.voice.eyebrow}</p><h1>{copy.voice.title}</h1><p className="page-description">{copy.voice.description}</p></div></section>
      <section className="content-section page-section"><div className="container voice-layout"><VoiceSimulator inbound={copy.voice.inbound} outbound={copy.voice.outbound} transcriptTitle={copy.voice.transcriptTitle} transcript={copy.voice.transcript} keypadTitle={copy.voice.keypadTitle} keypadHint={copy.voice.keypadHint} repeat={copy.voice.repeat} cancel={copy.voice.cancel} simulatorStatus={copy.voice.simulatorStatus} /><StatusMessage kind="warning"><span className="status-copy-with-icon"><ShieldAlert aria-hidden="true" size={17} /> {copy.voice.notice}</span></StatusMessage></div></section>
    </SiteFrame>
  );
}
