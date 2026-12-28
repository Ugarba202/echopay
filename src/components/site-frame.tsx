import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import type { Dictionary } from "@/lib/i18n";

type SiteFrameProps = {
  children: ReactNode;
  copy: Dictionary;
  current?: "demo" | "customer" | "agent" | "voice" | "evidence";
};

function Logo() {
  return (
    <Link className="brand-lockup" href="/" aria-label="EchoPay home">
      <span className="brand-mark" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span className="brand-name">EchoPay</span>
    </Link>
  );
}

export function SiteFrame({ children, copy, current }: SiteFrameProps) {
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header className="site-header">
        <div className="container header-inner">
          <Logo />
          <nav className="desktop-nav" aria-label="Primary navigation">
            <Link href="/#how-it-works">{copy.nav.howItWorks}</Link>
            <Link href="/customer#settings">{copy.nav.accessibility}</Link>
            <Link href="/evidence">{copy.nav.evidence}</Link>
          </nav>
          <Link className="button button-small button-primary" href="/demo">
            {copy.nav.startDemo}
            <ArrowRight aria-hidden="true" size={16} />
          </Link>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}>
        {current && (
          <div className="route-context" aria-label="Current product area">
            <div className="container route-context-inner">
              <span className="simulation-badge">
                <ShieldCheck aria-hidden="true" size={14} />
                {copy.demoOnly}
              </span>
              <span className="route-context-name">{current} space</span>
            </div>
          </div>
        )}
        {children}
      </main>
      <footer className="site-footer">
        <div className="container footer-inner">
          <div>
            <Logo />
            <p>{copy.home.footerNote}</p>
          </div>
          <div className="footer-links" aria-label="Footer navigation">
            <Link href="/demo">{copy.nav.startDemo}</Link>
            <Link href="/evidence">{copy.nav.evidence}</Link>
            <span>© 2026 EchoPay prototype</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "left",
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  align?: "left" | "center";
}) {
  return (
    <div className={`section-heading section-heading-${align}`}>
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h2>{title}</h2>
      {description && <p className="section-description">{description}</p>}
    </div>
  );
}

export function SimulationLabel({ children }: { children: ReactNode }) {
  return <span className="simulation-label">{children}</span>;
}
