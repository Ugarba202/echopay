import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Eye,
  HandCoins,
  Headphones,
  LockKeyhole,
  Mic2,
  Sparkles,
} from "lucide-react";
import { SectionHeading, SimulationLabel, SiteFrame } from "@/components/site-frame";
import { getDictionary } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "Accessible payments",
  description: "Explore the EchoPay accessible transaction authorization simulator.",
};

export default function Home() {
  const copy = getDictionary();

  return (
    <SiteFrame copy={copy}>
      <section className="hero-section">
        <div className="container hero-grid">
          <div className="hero-copy">
            <SimulationLabel>{copy.home.eyebrow}</SimulationLabel>
            <h1>{copy.home.title}</h1>
            <p className="hero-description">{copy.home.description}</p>
            <div className="hero-actions">
              <Link className="button button-primary button-large" href="/demo">
                {copy.home.primaryCta}
                <ArrowRight aria-hidden="true" size={18} />
              </Link>
              <Link className="text-link" href="#how-it-works">
                {copy.home.secondaryCta}
                <ArrowRight aria-hidden="true" size={16} />
              </Link>
            </div>
            <div className="hero-proof-row" aria-label="EchoPay product principles">
              <span><Check aria-hidden="true" size={15} /> Screen-reader ready</span>
              <span><Check aria-hidden="true" size={15} /> Synthetic by design</span>
            </div>
          </div>

          <div className="hero-visual" aria-label="EchoPay permission preview">
            <div className="floating-chip floating-chip-top"><Sparkles aria-hidden="true" size={16} /> Calm by default</div>
            <div className="permission-card">
              <div className="permission-card-header">
                <span className="icon-orb icon-orb-teal"><LockKeyhole aria-hidden="true" size={21} /></span>
                <span className="live-pill"><span aria-hidden="true" /> LIVE PREVIEW</span>
              </div>
              <p className="eyebrow">Permission check</p>
              <h2>Review before you approve.</h2>
              <div className="permission-amount">
                <span>Send to Musa Bello</span>
                <strong>₦12,500</strong>
              </div>
              <div className="permission-details">
                <div><span>Fee</span><strong>₦100</strong></div>
                <div><span>Total</span><strong>₦12,600</strong></div>
                <div><span>Agent</span><strong>Abba · EP-4821</strong></div>
              </div>
              <div className="permission-actions">
                <span className="button button-on-dark">Approve exact quote</span>
                <span className="button button-ghost-dark">Review again</span>
              </div>
              <p className="permission-footnote"><Eye aria-hidden="true" size={15} /> The customer stays in control</p>
            </div>
            <div className="floating-chip floating-chip-bottom"><span className="status-dot" aria-hidden="true" /> No real funds</div>
          </div>
        </div>
      </section>

      <section className="trust-strip" aria-label="EchoPay trust principle">
        <div className="container trust-strip-inner">
          <div className="trust-icon"><HandCoins aria-hidden="true" size={21} /></div>
          <div>
            <strong>{copy.home.trustTitle}</strong>
            <p>{copy.home.trustDescription}</p>
          </div>
          <span className="soft-tag">Sandbox only</span>
        </div>
      </section>

      <section className="content-section" id="how-it-works">
        <div className="container">
          <SectionHeading
            eyebrow="The EchoPay loop"
            title={copy.home.stepsTitle}
            description="Every screen is built around a simple promise: make the important details easy to hear, see, and confirm."
          />
          <div className="step-grid">
            {copy.home.steps.map((step) => (
              <article className="step-card" key={step.number}>
                <span className="step-number">{step.number}</span>
                <div className="step-icon"><Check aria-hidden="true" size={18} /></div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="content-section section-soft">
        <div className="container">
          <SectionHeading
            eyebrow="Made for confidence"
            title={copy.home.featureTitle}
            description="A friendly shell for customers, agents, and the voice path that connects them."
            align="center"
          />
          <div className="feature-grid">
            {[
              { icon: <Headphones aria-hidden="true" size={22} />, ...copy.home.features[0] },
              { icon: <LockKeyhole aria-hidden="true" size={22} />, ...copy.home.features[1] },
              { icon: <Mic2 aria-hidden="true" size={22} />, ...copy.home.features[2] },
            ].map((feature) => (
              <article className="feature-card" key={feature.title}>
                <div className="feature-icon">{feature.icon}</div>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="container cta-section">
        <div className="cta-card">
          <div>
            <SimulationLabel>Ready when you are</SimulationLabel>
            <h2>See the permission boundary in action.</h2>
            <p>Start with a synthetic session and explore both sides of the experience.</p>
          </div>
          <Link className="button button-on-dark button-large" href="/demo">
            {copy.nav.startDemo}
            <ArrowRight aria-hidden="true" size={18} />
          </Link>
        </div>
      </section>
    </SiteFrame>
  );
}
