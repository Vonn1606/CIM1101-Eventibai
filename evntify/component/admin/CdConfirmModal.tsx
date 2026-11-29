"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, X } from "lucide-react";
import type { OrganizationItem } from "@/lib/db/stats";

interface CdConfirmModalProps {
  organization: OrganizationItem | null;
  pending: boolean;
  onClose: () => void;
  onConfirm: (organization: OrganizationItem, reason?: string) => void;
}

export default function CdConfirmModal({
  organization,
  pending,
  onClose,
  onConfirm,
}: CdConfirmModalProps) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const isSuspend = organization?.status === "active";

  useEffect(() => {
    if (!organization) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const focusTimer = setTimeout(() => {
      const target =
        dialogRef.current?.querySelector<HTMLElement>("textarea, button[data-autofocus]") ??
        dialogRef.current;
      target?.focus();
    }, 10);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [organization, pending, onClose]);

  if (!organization) return null;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!organization) return;
    if (isSuspend) {
      const trimmed = reason.trim();
      if (!trimmed) {
        setError("Please provide a reason for suspending this organization.");
        return;
      }
      if (trimmed.length > 240) {
        setError("Reason must be 240 characters or fewer.");
        return;
      }
      onConfirm(organization, trimmed);
    } else {
      onConfirm(organization);
    }
  }

  return (
    <div
      className="cd-modal-scrim"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="cd-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cd-confirm-title"
        tabIndex={-1}
      >
        <div className="cd-modal-head">
          <div className={`cd-modal-icon ${isSuspend ? "suspend" : "reactivate"}`}>
            {isSuspend ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
          </div>
          <div className="cd-modal-head-text">
            <h2 id="cd-confirm-title" className="cd-modal-title">
              {isSuspend ? "Suspend Organization" : "Reactivate Organization"}
            </h2>
            <p className="cd-modal-sub">{organization.name}</p>
          </div>
          <button
            type="button"
            className="cd-modal-close"
            onClick={onClose}
            disabled={pending}
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="cd-modal-body">
          {isSuspend ? (
            <>
              <p className="cd-modal-desc">
                Suspending <strong>{organization.name}</strong> will block its members from
                submitting new event proposals and notify all organization officers.
              </p>
              <div className="cd-field">
                <label htmlFor="cd-suspend-reason" className="label">
                  Suspension Reason <span aria-hidden="true">*</span>
                </label>
                <textarea
                  id="cd-suspend-reason"
                  className="cd-textarea"
                  rows={3}
                  maxLength={240}
                  required
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Explain why this organization is being suspended (max 240 characters)..."
                />
                <div className="cd-field-meta">
                  <span>{error ? <em className="cd-field-err">{error}</em> : "Recorded in audit trail"}</span>
                  <span>{reason.length}/240</span>
                </div>
              </div>
            </>
          ) : (
            <p className="cd-modal-desc">
              Reactivating <strong>{organization.name}</strong> will restore its ability to
              submit event proposals and manage campus activities.
            </p>
          )}

          <div className="cd-modal-actions">
            <button
              type="button"
              className="cd-btn-ghost"
              onClick={onClose}
              disabled={pending}
            >
              Cancel
            </button>
            <button
              type="submit"
              data-autofocus
              disabled={pending}
              className={`cd-btn-confirm ${isSuspend ? "suspend" : "reactivate"}`}
            >
              {pending ? (
                <>
                  <Loader2 size={14} className="cd-spin" />
                  <span>{isSuspend ? "Suspending..." : "Reactivating..."}</span>
                </>
              ) : (
                <span>{isSuspend ? "Confirm Suspension" : "Confirm Reactivation"}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
