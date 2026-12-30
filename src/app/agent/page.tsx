import type { Metadata } from "next";
import { Check, ShieldCheck, UserRoundCheck } from "lucide-react";
import { AgentPortal } from "@/components/agent-portal";
import { SectionHeading, SiteFrame } from "@/components/site-frame";
import { getDictionary } from "@/lib/i18n";

export const metadata: Metadata = { title: "Agent space" };

export default function AgentPage() {
  const copy = getDictionary();

  return (
    <SiteFrame copy={copy} current="agent">
      <section className="page-hero page-hero-compact"><div className="container"><p className="eyebrow">{copy.agent.eyebrow}</p><h1>{copy.agent.title}</h1><p className="page-description">{copy.agent.description}</p></div></section>
      <section className="content-section page-section">
        <div className="container agent-layout">
          <aside className="identity-card surface" aria-labelledby="identity-title">
            <div className="identity-avatar"><UserRoundCheck aria-hidden="true" size={25} /></div>
            <p className="eyebrow">Assigned identity</p><h2 id="identity-title">{copy.agent.identityTitle}</h2><p>{copy.agent.identityDescription}</p>
            <div className="identity-meta"><span>ROLE</span><strong>AGENT · SYNTHETIC</strong></div><div className="identity-meta"><span>SCOPE</span><strong>ONE SESSION</strong></div>
          </aside>
          <div className="agent-main-column">
            <AgentPortal pairingTitle={copy.agent.pairingTitle} pairingLabel={copy.agent.pairingLabel} pairingPlaceholder={copy.agent.pairingPlaceholder} pair={copy.agent.pair} pairingRequired={copy.agent.pairingRequired} pairingSuccess={copy.agent.pairingSuccess} referenceLabel={copy.agent.referenceLabel} referencePlaceholder={copy.agent.referencePlaceholder} find={copy.agent.find} referenceRequired={copy.agent.referenceRequired} shellNotice={copy.agent.shellNotice} />
            <section className="surface guard-card" aria-labelledby="guard-title">
              <div className="card-heading-row"><SectionHeading eyebrow="Permission boundary" title={copy.agent.guardTitle} /><span className="icon-orb icon-orb-teal"><ShieldCheck aria-hidden="true" size={21} /></span></div>
              <ul className="guard-list">{copy.agent.guardItems.map((item) => <li key={item}><Check aria-hidden="true" size={17} />{item}</li>)}</ul>
            </section>
          </div>
        </div>
      </section>
    </SiteFrame>
  );
}
