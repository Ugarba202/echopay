import type { Metadata } from "next";
import { CheckCircle2, CircleDashed, FlaskConical, ShieldCheck } from "lucide-react";
import { SiteFrame } from "@/components/site-frame";
import { getDictionary } from "@/lib/i18n";

export const metadata: Metadata = { title: "Evidence" };

export default function EvidencePage() {
  const copy = getDictionary();
  return (
    <SiteFrame copy={copy} current="evidence">
      <section className="page-hero"><div className="container narrow-container"><p className="eyebrow">{copy.evidence.eyebrow}</p><h1>{copy.evidence.title}</h1><p className="page-description">{copy.evidence.description}</p></div></section>
      <section className="content-section page-section"><div className="container evidence-layout"><div className="evidence-grid">
        <EvidenceCard status={copy.evidence.verified} title={copy.evidence.foundationTitle} description={copy.evidence.foundationDescription} icon={<ShieldCheck aria-hidden="true" size={21} />} tone="verified" />
        <EvidenceCard status={copy.evidence.verified} title={copy.evidence.shellTitle} description={copy.evidence.shellDescription} icon={<CheckCircle2 aria-hidden="true" size={21} />} tone="verified" />
        <EvidenceCard status={copy.evidence.notRun} title={copy.evidence.researchTitle} description={copy.evidence.researchDescription} icon={<FlaskConical aria-hidden="true" size={21} />} tone="pending" />
      </div><section className="surface limitations-card" aria-labelledby="limitations-title"><div className="card-heading-row"><div><p className="eyebrow">Be precise</p><h2 id="limitations-title">{copy.evidence.limitationsTitle}</h2></div><CircleDashed aria-hidden="true" className="muted-icon" size={24} /></div><ul className="limitation-list">{copy.evidence.limitations.map((item) => <li key={item}>{item}</li>)}</ul></section></div></section>
    </SiteFrame>
  );
}

function EvidenceCard({ status, title, description, icon, tone }: { status: string; title: string; description: string; icon: React.ReactNode; tone: "verified" | "pending" }) {
  return <article className={`evidence-card surface evidence-${tone}`}><div className="evidence-card-header"><span className="evidence-icon">{icon}</span><span className="evidence-status">{status}</span></div><h2>{title}</h2><p>{description}</p></article>;
}
