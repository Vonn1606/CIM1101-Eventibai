"use client";

import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileClock,
  Layers,
  PlusCircle,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import type { OrganizationItem, OrganizerItem } from "@/lib/db/stats";
import {
  createOrganizationWithOrganizer,
  decideOrganizerApplication,
} from "@/app/actions/organizer-application";
import { setOrganizationStatus } from "@/app/actions/organization-admin";
import OrOrganizerCard from "./OrOrganizerCard";
import CdOrganizationCard from "./CdOrganizationCard";
import CdConfirmModal from "./CdConfirmModal";

export type DirectoryTab = "organizers" | "organizations";
type Sort = "name" | "pending" | "events";

export interface CollegeFilterOption {
  id: string;
  name: string;
  slug: string;
}

export interface ApplicationItem {
  id: string;
  userId: string;
  applicantName: string;
  applicantEmail: string;
  studentNumber: string;
  orgName: string;
  position: string;
  department: string;
  reason: string;
  status: string;
  createdAt: string;
}

interface CdDirectoryViewProps {
  initialTab?: DirectoryTab;
  initialOrganizers?: OrganizerItem[];
  initialOrganizations?: OrganizationItem[];
  initialApplications?: ApplicationItem[];
  colleges?: CollegeFilterOption[];
}

const LEAD_PAGE_SIZE = 6;
const ORG_PAGE_SIZE = 12;

export default function CdDirectoryView({
  initialTab = "organizers",
  initialOrganizers = [],
  initialOrganizations = [],
  initialApplications = [],
  colleges = [],
}: CdDirectoryViewProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<DirectoryTab>(initialTab);
  const tabRefs = useRef<Record<DirectoryTab, HTMLButtonElement | null>>({
    organizers: null,
    organizations: null,
  });

  // Old Organizers view state (preserved)
  const [college, setCollege] = useState("ALL");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const [page, setPage] = useState(1);

  // Organizations tab state
  const [organizations, setOrganizations] = useState<OrganizationItem[]>(initialOrganizations);
  const [orgQuery, setOrgQuery] = useState("");
  const [orgCollege, setOrgCollege] = useState("ALL");
  const [orgPage, setOrgPage] = useState(1);
  const [confirmOrg, setConfirmOrg] = useState<OrganizationItem | null>(null);
  const [isStatusPending, startStatusTransition] = useTransition();

  // Applications & Add Org modal state
  const [applications, setApplications] = useState<ApplicationItem[]>(initialApplications);
  const [appFilter, setAppFilter] = useState<"pending" | "all">("pending");
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newStudentIdentifier, setNewStudentIdentifier] = useState("");
  const [newPosition, setNewPosition] = useState("Lead Organizer");
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Toast
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const switchTab = useCallback(
    (tab: DirectoryTab) => {
      setActiveTab(tab);
      router.replace(`/admin/user-and-organizer?tab=${tab}`, { scroll: false });
    },
    [router]
  );

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: DirectoryTab) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const next: DirectoryTab = current === "organizers" ? "organizations" : "organizers";
      switchTab(next);
      tabRefs.current[next]?.focus();
    }
  };

  // Old Organizers view computations
  const ORGANIZERS = initialOrganizers;
  const totalPending = ORGANIZERS.reduce((n, o) => n + o.pendingProposals, 0);

  const collegeTabs = useMemo(() => {
    const unique = Array.from(new Set(ORGANIZERS.map((o) => o.college)));
    return [{ key: "ALL", label: "All Colleges" }, ...unique.map((c) => ({ key: c, label: c }))];
  }, [ORGANIZERS]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: ORGANIZERS.length };
    ORGANIZERS.forEach((o) => {
      c[o.college] = (c[o.college] ?? 0) + 1;
    });
    return c;
  }, [ORGANIZERS]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ORGANIZERS.filter((o) => college === "ALL" || o.college === college)
      .filter(
        (o) =>
          !q ||
          o.name.toLowerCase().includes(q) ||
          o.org.toLowerCase().includes(q) ||
          o.role.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        if (sort === "pending") return b.pendingProposals - a.pendingProposals;
        if (sort === "events") return b.activeEvents - a.activeEvents;
        return a.name.localeCompare(b.name);
      });
  }, [ORGANIZERS, college, query, sort]);

  const pages = Math.max(1, Math.ceil(list.length / LEAD_PAGE_SIZE));
  const current = Math.min(page, pages);
  const visible = list.slice((current - 1) * LEAD_PAGE_SIZE, current * LEAD_PAGE_SIZE);
  const activeLabel = collegeTabs.find((t) => t.key === college)?.label ?? "All Colleges";

  const pendingApps = applications.filter((a) => a.status === "pending");
  const displayedApps = appFilter === "pending" ? pendingApps : applications;

  function onMessage(o: OrganizerItem) {
    flash(`Message thread opened with ${o.name} (${o.org}).`);
  }

  // Organizations tab computations
  const filteredOrganizations = useMemo(() => {
    const q = orgQuery.trim().toLowerCase();
    return organizations.filter((o) => {
      if (orgCollege !== "ALL" && o.college !== orgCollege) return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.shortName.toLowerCase().includes(q) ||
        o.leadName.toLowerCase().includes(q) ||
        o.college.toLowerCase().includes(q)
      );
    });
  }, [organizations, orgQuery, orgCollege]);

  const orgTotalPages = Math.max(1, Math.ceil(filteredOrganizations.length / ORG_PAGE_SIZE));
  const safeOrgPage = Math.min(orgPage, orgTotalPages);
  const pagedOrganizations = filteredOrganizations.slice(
    (safeOrgPage - 1) * ORG_PAGE_SIZE,
    safeOrgPage * ORG_PAGE_SIZE
  );

  function handleConfirmStatus(org: OrganizationItem, reason?: string) {
    const nextStatus: "active" | "suspended" = org.status === "active" ? "suspended" : "active";
    const previous = organizations;

    setOrganizations((prev) =>
      prev.map((item) =>
        item.id === org.id
          ? {
              ...item,
              status: nextStatus,
              suspendedReason: nextStatus === "suspended" ? (reason ?? null) : null,
            }
          : item
      )
    );

    startStatusTransition(async () => {
      const res = await setOrganizationStatus({
        organizationId: org.id,
        status: nextStatus,
        reason,
      });

      setConfirmOrg(null);
      if (res.error) {
        setOrganizations(previous);
        flash(res.error);
        return;
      }

      flash(
        nextStatus === "suspended"
          ? "Organization suspended. Action logged to the audit trail."
          : "Organization reactivated. Action logged to the audit trail."
      );
    });
  }

  async function handleApplicationDecision(id: string, decision: "approved" | "rejected") {
    setDecidingId(id);
    const res = await decideOrganizerApplication(id, decision);
    setDecidingId(null);

    if (res.error) {
      flash(`Failed to update application: ${res.error}`);
    } else {
      setApplications((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status: decision } : a))
      );
      flash(`Application marked as ${decision}.`);
    }
  }

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault();
    setModalError(null);
    setCreatingOrg(true);
    const res = await createOrganizationWithOrganizer({
      orgName: newOrgName,
      studentEmailOrNumber: newStudentIdentifier,
      position: newPosition,
    });
    setCreatingOrg(false);

    if (res.error) {
      setModalError(res.error);
    } else {
      flash(`✓ Organization "${newOrgName}" created and assigned to ${res.studentName || "student"}!`);
      setAddModalOpen(false);
      setNewOrgName("");
      setNewStudentIdentifier("");
      router.refresh();
    }
  }

  return (
    <div className="or-page">
      {/* Shared Event & Organizers Banner */}
      <section className="or-hero">
        <div className="or-hero-text">
          <div className="or-eyebrow">
            <i />
            <span>People &amp; Organizations</span>
          </div>
          <h1>Event &amp; Organizers</h1>
          <p>
            Manage student organizers across colleges, oversee recognized campus
            organizations, and follow proposals in the approval pipeline.
          </p>
        </div>
        <div className="or-stats">
          <div className="or-stat">
            <span className="or-stat-icon" style={{ background: "#E6EEFF" }}>
              <Users size={20} color="#B80035" />
            </span>
            <div>
              <div className="label">Total</div>
              <div className="or-stat-val">
                <b>{ORGANIZERS.length}</b>
                <span>Organizers</span>
              </div>
            </div>
          </div>
          <div className="or-stat">
            <span className="or-stat-icon" style={{ background: "#FFDADA" }}>
              <FileClock size={20} color="#920028" />
            </span>
            <div>
              <div className="label">Pending</div>
              <div className="or-stat-val">
                <b>{totalPending}</b>
                <span>Proposals</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Directory Tabs Directly Below Banner */}
      <div className="cd-main-tabbar">
        <div className="cd-tablist" role="tablist" aria-label="Directory views">
          <button
            ref={(el) => {
              tabRefs.current.organizers = el;
            }}
            type="button"
            role="tab"
            id="cd-tab-organizers"
            aria-selected={activeTab === "organizers"}
            aria-controls="cd-panel-organizers"
            tabIndex={activeTab === "organizers" ? 0 : -1}
            className={`cd-tab ${activeTab === "organizers" ? "active" : ""}`}
            onClick={() => switchTab("organizers")}
            onKeyDown={(e) => handleTabKeyDown(e, "organizers")}
          >
            <Users size={15} />
            <span>Organizers</span>
            <span className="cd-tab-count">{ORGANIZERS.length}</span>
          </button>

          <button
            ref={(el) => {
              tabRefs.current.organizations = el;
            }}
            type="button"
            role="tab"
            id="cd-tab-organizations"
            aria-selected={activeTab === "organizations"}
            aria-controls="cd-panel-organizations"
            tabIndex={activeTab === "organizations" ? 0 : -1}
            className={`cd-tab ${activeTab === "organizations" ? "active" : ""}`}
            onClick={() => switchTab("organizations")}
            onKeyDown={(e) => handleTabKeyDown(e, "organizations")}
          >
            <Building2 size={15} />
            <span>Organizations</span>
            <span className="cd-tab-count">{organizations.length}</span>
          </button>
        </div>
      </div>

      {/* TAB 1: ORGANIZERS (Old UI Preserved) */}
      {activeTab === "organizers" && (
        <div
          id="cd-panel-organizers"
          role="tabpanel"
          aria-labelledby="cd-tab-organizers"
        >
          <section className="or-controls">
            <div className="or-controls-row">
              <div className="or-search">
                <Search size={15} />
                <input
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search student or organizer name…"
                  aria-label="Search organizers"
                />
                {query && (
                  <button type="button" aria-label="Clear search" onClick={() => setQuery("")}>
                    <X size={13} />
                  </button>
                )}
              </div>
              <div className="or-quick">
                <button
                  type="button"
                  className="or-primary"
                  onClick={() => setAddModalOpen(true)}
                >
                  <PlusCircle size={15} />
                  Add Organization / Organizer
                </button>
              </div>
            </div>

            <div className="or-tabs" role="tablist" aria-label="Filter by college">
              {collegeTabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={college === t.key}
                  className={college === t.key ? "on" : ""}
                  onClick={() => {
                    setCollege(t.key);
                    setPage(1);
                  }}
                >
                  {t.key === "ALL" && <Layers size={14} />}
                  {t.label}
                  <em>{counts[t.key] ?? 0}</em>
                </button>
              ))}
            </div>
          </section>

          {/* Pending Applications Section */}
          <section
            className="or-applications ed-card"
            style={{
              padding: "24px",
              background: "#fff",
              borderRadius: "12px",
              border: "1px solid #ECE5DF",
              margin: "24px 32px 0",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "16px",
                flexWrap: "wrap",
                gap: "12px",
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <h2 style={{ fontSize: "18px", fontWeight: "700", color: "#1E1B19" }}>
                    Organizer Applications from Students
                  </h2>
                  {pendingApps.length > 0 && (
                    <span
                      style={{
                        background: "#FCECEF",
                        color: "#8C233C",
                        fontSize: "11px",
                        fontWeight: "700",
                        padding: "2px 8px",
                        borderRadius: "9999px",
                      }}
                    >
                      {pendingApps.length} pending
                    </span>
                  )}
                </div>
                <p style={{ fontSize: "12px", color: "#7A6B68", marginTop: "2px" }}>
                  Review student requests to establish organizations or be assigned as campus organizers.
                </p>
              </div>

              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  onClick={() => setAppFilter("pending")}
                  style={{
                    padding: "6px 12px",
                    borderRadius: "6px",
                    fontSize: "12px",
                    fontWeight: "600",
                    background: appFilter === "pending" ? "#651C32" : "#FAF5F2",
                    color: appFilter === "pending" ? "#fff" : "#7A6B68",
                    border: "1px solid #ECE2DC",
                    cursor: "pointer",
                  }}
                >
                  Pending Only ({pendingApps.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAppFilter("all")}
                  style={{
                    padding: "6px 12px",
                    borderRadius: "6px",
                    fontSize: "12px",
                    fontWeight: "600",
                    background: appFilter === "all" ? "#651C32" : "#FAF5F2",
                    color: appFilter === "all" ? "#fff" : "#7A6B68",
                    border: "1px solid #ECE2DC",
                    cursor: "pointer",
                  }}
                >
                  All ({applications.length})
                </button>
              </div>
            </div>

            {displayedApps.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {displayedApps.map((app) => (
                  <div
                    key={app.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      padding: "16px",
                      borderRadius: "10px",
                      background: "#FAF5F2",
                      border: "1px solid #ECE2DC",
                      gap: "16px",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ flex: "1 1 300px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <b style={{ fontSize: "14px", color: "#1E1B19" }}>{app.applicantName}</b>
                        <span style={{ fontSize: "11px", color: "#7A6B68" }}>
                          ({app.applicantEmail} · {app.studentNumber})
                        </span>
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: "700",
                            padding: "2px 6px",
                            borderRadius: "4px",
                            textTransform: "uppercase",
                            background:
                              app.status === "approved"
                                ? "#D1FAE5"
                                : app.status === "rejected"
                                  ? "#FEE2E2"
                                  : "#FEF3C7",
                            color:
                              app.status === "approved"
                                ? "#065F46"
                                : app.status === "rejected"
                                  ? "#991B1B"
                                  : "#92400E",
                          }}
                        >
                          {app.status}
                        </span>
                      </div>
                      <p style={{ fontSize: "13px", fontWeight: "600", color: "#651C32", marginTop: "4px" }}>
                        {app.orgName} —{" "}
                        <span style={{ color: "#1E1B19", fontWeight: "500" }}>{app.position}</span>
                        {app.department && (
                          <span style={{ color: "#7A6B68", fontWeight: "400" }}> ({app.department})</span>
                        )}
                      </p>
                      <p style={{ fontSize: "12px", color: "#554243", marginTop: "6px", fontStyle: "italic" }}>
                        &ldquo;{app.reason}&rdquo;
                      </p>
                      <span style={{ fontSize: "11px", color: "#8A7B78", marginTop: "4px", display: "inline-block" }}>
                        Submitted on {app.createdAt}
                      </span>
                    </div>

                    {app.status === "pending" && (
                      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexShrink: 0 }}>
                        <button
                          type="button"
                          disabled={decidingId === app.id}
                          onClick={() => void handleApplicationDecision(app.id, "rejected")}
                          style={{
                            padding: "8px 14px",
                            borderRadius: "8px",
                            border: "1px solid #BA1A1A",
                            color: "#BA1A1A",
                            background: "#fff",
                            fontSize: "12px",
                            fontWeight: "600",
                            cursor: "pointer",
                          }}
                        >
                          Decline
                        </button>
                        <button
                          type="button"
                          disabled={decidingId === app.id}
                          onClick={() => void handleApplicationDecision(app.id, "approved")}
                          style={{
                            padding: "8px 14px",
                            borderRadius: "8px",
                            border: "none",
                            background: "#0E6245",
                            color: "#fff",
                            fontSize: "12px",
                            fontWeight: "600",
                            cursor: "pointer",
                          }}
                        >
                          Approve
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ fontSize: "13px", color: "#7A6B68", padding: "12px 0", textAlign: "center" }}>
                No {appFilter === "pending" ? "pending " : ""}student organizer applications.
              </p>
            )}
          </section>

          <section className="or-body">
            <div className="or-countbar">
              <div className="or-count-left">
                <span className="t-12 muted-brown">Showing results for</span>
                <span className="or-filter-pill">{activeLabel}</span>
                <i className="or-dot" />
                <span className="t-12 muted">{list.length} organizers</span>
              </div>
              <label className="or-sort">
                <span className="label">Sort by</span>
                <span className="or-select">
                  <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort organizers">
                    <option value="name">Name (A to Z)</option>
                    <option value="pending">Most pending proposals</option>
                    <option value="events">Most active events</option>
                  </select>
                  <ChevronDown size={12} />
                </span>
              </label>
            </div>

            {visible.length ? (
              <div className="or-grid">
                {visible.map((o) => (
                  <OrOrganizerCard
                    key={o.id}
                    organizer={o}
                    showCollege={college === "ALL"}
                    onMessage={onMessage}
                  />
                ))}
              </div>
            ) : (
              <div className="or-empty">
                <Users size={20} />
                <p>No organizers match these filters. Clear the search or pick another college.</p>
              </div>
            )}

            <footer className="or-footer">
              <div className="or-footer-left">
                <CheckCircle2 size={14} color="#0050D4" />
                <span className="t-12 muted">
                  Showing {visible.length ? (current - 1) * LEAD_PAGE_SIZE + 1 : 0} to{" "}
                  {(current - 1) * LEAD_PAGE_SIZE + visible.length} of {list.length} organizers. Audit trail is kept
                  for every change.
                </span>
              </div>
              <div className="or-pager">
                <button type="button" disabled={current <= 1} onClick={() => setPage(current - 1)}>
                  <ChevronLeft size={12} /> Previous
                </button>
                <span className="or-page-no">
                  Page {current} of {pages}
                </span>
                <button type="button" disabled={current >= pages} onClick={() => setPage(current + 1)}>
                  Next <ChevronRight size={12} />
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {/* TAB 2: ORGANIZATIONS */}
      {activeTab === "organizations" && (
        <div
          id="cd-panel-organizations"
          role="tabpanel"
          aria-labelledby="cd-tab-organizations"
        >
          <section className="or-controls">
            <div className="or-controls-row">
              <div className="or-search">
                <Search size={15} />
                <input
                  type="search"
                  aria-label="Search organizations"
                  placeholder="Search organization or lead organizer…"
                  value={orgQuery}
                  onChange={(e) => {
                    setOrgQuery(e.target.value);
                    setOrgPage(1);
                  }}
                />
                {orgQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setOrgQuery("");
                      setOrgPage(1);
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <div className="or-quick">
                <button
                  type="button"
                  className="or-primary"
                  onClick={() => setAddModalOpen(true)}
                >
                  <PlusCircle size={15} />
                  Add Organization / Organizer
                </button>
              </div>
            </div>

            <div className="or-tabs" role="tablist" aria-label="Filter organizations by college">
              <button
                type="button"
                role="tab"
                aria-selected={orgCollege === "ALL"}
                className={orgCollege === "ALL" ? "on" : ""}
                onClick={() => {
                  setOrgCollege("ALL");
                  setOrgPage(1);
                }}
              >
                <Layers size={14} />
                All Colleges
                <em>{organizations.length}</em>
              </button>
              {colleges.map((c) => {
                const count = organizations.filter((o) => o.college === c.name).length;
                if (count === 0) return null;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={orgCollege === c.name}
                    className={orgCollege === c.name ? "on" : ""}
                    onClick={() => {
                      setOrgCollege(c.name);
                      setOrgPage(1);
                    }}
                  >
                    {c.name}
                    <em>{count}</em>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="or-body">
            <div className="or-countbar">
              <div className="or-count-left">
                <span className="t-12 muted-brown">Showing results for</span>
                <span className="or-filter-pill">
                  {orgCollege === "ALL" ? "All Colleges" : orgCollege}
                </span>
                <i className="or-dot" />
                <span className="t-12 muted">{filteredOrganizations.length} organizations</span>
              </div>
            </div>

            {pagedOrganizations.length > 0 ? (
              <div className="cd-org-grid">
                {pagedOrganizations.map((org) => (
                  <CdOrganizationCard
                    key={org.id}
                    organization={org}
                    onAction={(target) => setConfirmOrg(target)}
                  />
                ))}
              </div>
            ) : (
              <div className="or-empty">
                <Building2 size={20} />
                <p>No organizations matched your search or college filter.</p>
              </div>
            )}

            <footer className="or-footer">
              <div className="or-footer-left">
                <ShieldCheck size={14} color="#0050D4" />
                <span className="t-12 muted">
                  Every organization status change is recorded in the audit trail.
                </span>
              </div>
              <div className="or-pager">
                <button
                  type="button"
                  disabled={safeOrgPage <= 1}
                  onClick={() => setOrgPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={12} /> Previous
                </button>
                <span className="or-page-no">
                  Page {safeOrgPage} of {orgTotalPages}
                </span>
                <button
                  type="button"
                  disabled={safeOrgPage >= orgTotalPages}
                  onClick={() => setOrgPage((p) => Math.min(orgTotalPages, p + 1))}
                >
                  Next <ChevronRight size={12} />
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {/* Suspend / Reactivate Confirmation Modal */}
      <CdConfirmModal
        key={confirmOrg?.id ?? "closed"}
        organization={confirmOrg}
        pending={isStatusPending}
        onClose={() => setConfirmOrg(null)}
        onConfirm={handleConfirmStatus}
      />

      {/* Add Organization / Organizer Modal */}
      {addModalOpen && (
        <div
          className="cd-modal-scrim"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creatingOrg) setAddModalOpen(false);
          }}
        >
          <div className="cd-modal" role="dialog" aria-modal="true" aria-labelledby="cd-add-org-title">
            <div className="cd-modal-head">
              <div className="cd-modal-head-text">
                <h2 id="cd-add-org-title" className="cd-modal-title">
                  Add Organization / Organizer
                </h2>
                <p className="cd-modal-sub">
                  Create a student organization and assign a lead organizer.
                </p>
              </div>
              <button
                type="button"
                className="cd-modal-close"
                onClick={() => setAddModalOpen(false)}
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateOrg} className="cd-modal-body">
              {modalError && (
                <p className="cd-field-err" role="alert">
                  {modalError}
                </p>
              )}
              <div className="cd-field">
                <label htmlFor="cd-new-org" className="label">
                  Organization Name
                </label>
                <input
                  id="cd-new-org"
                  className="cd-input"
                  style={{ paddingLeft: 12 }}
                  required
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder="e.g. League of Information Technology Students"
                />
              </div>
              <div className="cd-field">
                <label htmlFor="cd-new-student" className="label">
                  Student Email or Number
                </label>
                <input
                  id="cd-new-student"
                  className="cd-input"
                  style={{ paddingLeft: 12 }}
                  required
                  value={newStudentIdentifier}
                  onChange={(e) => setNewStudentIdentifier(e.target.value)}
                  placeholder="e.g. student@ue.edu.ph or 20241234567"
                />
              </div>
              <div className="cd-field">
                <label htmlFor="cd-new-pos" className="label">
                  Position
                </label>
                <input
                  id="cd-new-pos"
                  className="cd-input"
                  style={{ paddingLeft: 12 }}
                  required
                  value={newPosition}
                  onChange={(e) => setNewPosition(e.target.value)}
                />
              </div>
              <div className="cd-modal-actions">
                <button
                  type="button"
                  className="cd-btn-ghost"
                  onClick={() => setAddModalOpen(false)}
                  disabled={creatingOrg}
                >
                  Cancel
                </button>
                <button type="submit" className="cd-btn-primary" disabled={creatingOrg}>
                  {creatingOrg ? "Creating..." : "Create & Assign"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="or-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
