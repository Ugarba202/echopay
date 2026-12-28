"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Eye,
  EyeOff,
  History,
  WalletCards,
} from "lucide-react";
import { StatusMessage } from "@/components/status-message";

type CustomerDashboardProps = {
  balanceLabel: string;
  balanceHidden: string;
  showBalance: string;
  hideBalance: string;
  balanceStatus: string;
  sendTitle: string;
  sendDescription: string;
  withdrawTitle: string;
  withdrawDescription: string;
  historyTitle: string;
  historyDescription: string;
  open: string;
  recentTitle: string;
  recentEmpty: string;
};

export function CustomerDashboard(props: CustomerDashboardProps) {
  const [visible, setVisible] = useState(false);

  return (
    <>
      <section className="balance-card" aria-labelledby="balance-title">
        <div className="balance-card-glow" aria-hidden="true" />
        <div className="balance-card-content">
          <div className="balance-label-row">
            <span id="balance-title">{props.balanceLabel}</span>
            <span className="balance-currency">NGN · SANDBOX</span>
          </div>
          <div className="balance-value" aria-live="polite">
            {visible ? "₦45,500.00" : "••••••••"}
          </div>
          <p>{visible ? "Synthetic balance · never real funds" : props.balanceHidden}</p>
          <button
            className="button button-on-dark"
            type="button"
            onClick={() => setVisible((current) => !current)}
            aria-pressed={visible}
          >
            {visible ? <EyeOff aria-hidden="true" size={16} /> : <Eye aria-hidden="true" size={16} />}
            {visible ? props.hideBalance : props.showBalance}
          </button>
        </div>
        <WalletCards className="balance-card-icon" aria-hidden="true" size={128} strokeWidth={1} />
      </section>
      <div className="sr-only" role="status" aria-live="polite">
        {visible ? props.balanceStatus : props.balanceHidden}
      </div>

      <div className="action-grid" aria-label="Customer actions">
        <ActionCard
          href="#send"
          icon={<ArrowUpRight aria-hidden="true" size={20} />}
          title={props.sendTitle}
          description={props.sendDescription}
          label={props.open}
          tone="teal"
        />
        <ActionCard
          href="#withdraw"
          icon={<ArrowDownLeft aria-hidden="true" size={20} />}
          title={props.withdrawTitle}
          description={props.withdrawDescription}
          label={props.open}
          tone="lavender"
        />
        <ActionCard
          href="#history"
          icon={<History aria-hidden="true" size={20} />}
          title={props.historyTitle}
          description={props.historyDescription}
          label={props.open}
          tone="sand"
        />
      </div>

      <section className="surface activity-card" id="history" aria-labelledby="recent-title">
        <div className="card-heading-row">
          <div>
            <p className="eyebrow">Activity</p>
            <h2 id="recent-title">{props.recentTitle}</h2>
          </div>
          <span className="soft-tag">No activity</span>
        </div>
        <StatusMessage>{props.recentEmpty}</StatusMessage>
      </section>
    </>
  );
}

function ActionCard({
  href,
  icon,
  title,
  description,
  label,
  tone,
}: {
  href: string;
  icon: ReactNode;
  title: string;
  description: string;
  label: string;
  tone: "teal" | "lavender" | "sand";
}) {
  return (
    <Link className={`action-card action-card-${tone}`} href={href}>
      <span className="action-card-icon">{icon}</span>
      <span className="action-card-copy">
        <strong>{title}</strong>
        <span>{description}</span>
      </span>
      <span className="action-card-link">{label} <span aria-hidden="true">→</span></span>
    </Link>
  );
}
