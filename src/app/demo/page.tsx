import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Headphones, UserRound } from "lucide-react";
import { DemoSessionCard } from "@/components/demo-session-card";
import { SectionHeading, SiteFrame } from "@/components/site-frame";
import { getDictionary } from "@/lib/i18n";

export const metadata: Metadata = { title: "Start a demo" };

export default function DemoPage() {
  const copy = getDictionary();

  return (
    <SiteFrame copy={copy} current="demo">
      <section className="page-hero">
        <div className="container narrow-container">
          <p className="eyebrow">{copy.demo.eyebrow}</p>
          <h1>{copy.demo.title}</h1>
          <p className="page-description">{copy.demo.description}</p>
        </div>
      </section>
      <section className="content-section page-section">
        <div className="container demo-layout">
          <DemoSessionCard
            title={copy.demo.sessionTitle}
            ready={copy.demo.sessionReady}
            started={copy.demo.sessionStarted}
            startLabel={copy.demo.start}
            resetLabel={copy.demo.reset}
            resetHint={copy.demo.resetHint}
            pairLabel={copy.demo.pairLabel}
            pairingTitle={copy.demo.pairingTitle}
            pairingHint={copy.demo.pairingHint}
            copyPairing={copy.demo.copyPairing}
            copiedPairing={copy.demo.copiedPairing}
          />
          <div className="demo-side-column">
            <SectionHeading title={copy.demo.guideTitle} description={copy.demo.guideDescription} />
            <RoleCard href="/customer" icon={<UserRound aria-hidden="true" size={21} />} title={copy.demo.customerTitle} description={copy.demo.customerDescription} cta={copy.demo.customerCta} tone="teal" />
            <RoleCard href="/agent" icon={<Headphones aria-hidden="true" size={21} />} title={copy.demo.agentTitle} description={copy.demo.agentDescription} cta={copy.demo.agentCta} tone="lavender" />
          </div>
        </div>
      </section>
    </SiteFrame>
  );
}

function RoleCard({ href, icon, title, description, cta, tone }: { href: string; icon: React.ReactNode; title: string; description: string; cta: string; tone: "teal" | "lavender" }) {
  return (
    <Link className={`role-card role-card-${tone}`} href={href}>
      <span className="role-card-icon">{icon}</span>
      <span className="role-card-copy"><strong>{title}</strong><span>{description}</span></span>
      <span className="action-card-link">{cta} <ArrowRight aria-hidden="true" size={16} /></span>
    </Link>
  );
}
