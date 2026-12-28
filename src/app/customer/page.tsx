import type { Metadata } from "next";
import { AccessibilitySettings } from "@/components/accessibility-settings";
import { CustomerDashboard } from "@/components/customer-dashboard";
import { SectionHeading, SiteFrame } from "@/components/site-frame";
import { getDictionary } from "@/lib/i18n";

export const metadata: Metadata = { title: "Customer space" };

export default function CustomerPage() {
  const copy = getDictionary();

  return (
    <SiteFrame copy={copy} current="customer">
      <section className="page-hero page-hero-compact">
        <div className="container">
          <p className="eyebrow">{copy.customer.eyebrow}</p>
          <h1>{copy.customer.title}</h1>
          <p className="page-description">{copy.customer.description}</p>
        </div>
      </section>
      <section className="content-section page-section">
        <div className="container dashboard-layout">
          <CustomerDashboard {...copy.customer} />
          <AccessibilitySettings title={copy.customer.settingsTitle} language={copy.customer.language} languageStatus={copy.customer.languageStatus} english={copy.customer.english} hausa={copy.customer.hausa} audio={copy.customer.audio} audioOn={copy.customer.audioOn} audioOff={copy.customer.audioOff} audioStatus={copy.customer.audioStatus} />
          <div className="draft-note">
            <SectionHeading eyebrow="Language support" title="Make the experience feel familiar." description={copy.shell.draftLanguageNote} />
          </div>
        </div>
      </section>
    </SiteFrame>
  );
}
