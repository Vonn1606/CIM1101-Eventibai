"use client";

import type { OrganizationItem } from "@/lib/db/stats";

export function collegeColour(name: string): { bg: string; fg: string } {
  const palettes = [
    { bg: "#DBE1FF", fg: "#00174B" },
    { bg: "#DAE2FD", fg: "#131B2E" },
    { bg: "#DDE9FF", fg: "#0D1C2F" },
    { bg: "#FFDADA", fg: "#40000C" },
    { bg: "#D9F5E3", fg: "#0A3320" },
    { bg: "#FFF3DA", fg: "#3B2300" },
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return palettes[Math.abs(hash) % palettes.length];
}

interface CdOrganizationCardProps {
  organization: OrganizationItem;
  onAction: (org: OrganizationItem) => void;
}

export default function CdOrganizationCard({
  organization,
  onAction,
}: CdOrganizationCardProps) {
  const isSuspended = organization.status === "suspended";
  const tone = collegeColour(organization.name);

  return (
    <article className={`cd-org-card ${isSuspended ? "suspended" : ""}`}>
      <div className="cd-org-top">
        <div className="cd-org-head">
          <div
            className="cd-org-monogram"
            style={{ background: tone.bg, color: tone.fg }}
            aria-hidden="true"
          >
            {organization.initials}
          </div>
          <span className={`cd-status-pill ${isSuspended ? "suspended" : "active"}`}>
            <i className="cd-status-dot" aria-hidden="true" />
            {isSuspended ? "Suspended" : "Active"}
          </span>
        </div>

        <h3 className="cd-org-name" title={organization.name}>
          {organization.name}
        </h3>
        <p className="cd-org-college">{organization.college}</p>
      </div>

      <div className="cd-org-bottom">
        <div className="cd-org-lead">
          <span className="label">Lead Organizer</span>
          <span className="cd-org-lead-val">{organization.leadName}</span>
        </div>

        <div className="cd-org-stats">
          <div className="cd-stat-box">
            <span className="cd-stat-val">{organization.memberCount}</span>
            <span className="label">Members</span>
          </div>
          <div className="cd-stat-box">
            <span className="cd-stat-val">{organization.upcomingEvents}</span>
            <span className="label">Upcoming Events</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onAction(organization)}
          className={`cd-org-action ${isSuspended ? "reactivate" : "suspend"}`}
        >
          {isSuspended ? "Reactivate Organization" : "Suspend Organization"}
        </button>
      </div>
    </article>
  );
}
