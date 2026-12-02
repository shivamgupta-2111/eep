"use client";

import { useState } from "react";
import { useStore } from "@/lib/store";
import { Card, Field, NoAccess, PageHeader } from "@/components/ui";

export default function SettingsPage() {
  const { data, user, update, resetDemo } = useStore();
  const [f, setF] = useState(data.settings);
  const [saved, setSaved] = useState(false);
  if (user!.role !== "admin") return <NoAccess />;

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Settings" subtitle="Firm details and alert thresholds" />
      <Card title="Firm">
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            update((d) => {
              d.settings = {
                ...d.settings,
                firmName: f.firmName,
                ownerName: f.ownerName,
                expiryWarningDays: f.expiryWarningDays,
              };
            });
            setSaved(true);
            setTimeout(() => setSaved(false), 2000);
          }}
        >
          <div className="sm:col-span-2">
            <Field label="Firm name">
              <input
                className="input"
                value={f.firmName}
                onChange={(e) => setF({ ...f, firmName: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Owner name">
            <input
              className="input"
              value={f.ownerName}
              onChange={(e) => setF({ ...f, ownerName: e.target.value })}
            />
          </Field>
          <Field label="Warn about expiry (days before)">
            <input
              className="input"
              type="number"
              min={1}
              value={f.expiryWarningDays}
              onChange={(e) => setF({ ...f, expiryWarningDays: Number(e.target.value) })}
            />
          </Field>
          <div className="sm:col-span-2 flex items-center justify-end gap-3">
            {saved && <span className="text-sm text-emerald-700">Saved</span>}
            <button className="btn-primary">Save settings</button>
          </div>
        </form>
      </Card>
      <Card title="Board targets" subtitle="Shown as gauges on the admin and executive dashboards">
        <div className="grid gap-4 sm:grid-cols-3">
          {(
            [
              ["salesTarget", "Sales target per month (₹)", 1500000],
              ["marginTarget", "Gross margin target (%)", 22],
              ["stockTurnTarget", "Stock turns a year (×)", 6],
            ] as const
          ).map(([k, label, def]) => (
            <label key={k} className="block">
              <span className="label">{label}</span>
              <input
                className="input"
                type="number"
                min={0}
                value={data.settings[k] ?? def}
                onChange={(e) =>
                  update((d) => {
                    d.settings[k] = Math.max(0, Number(e.target.value));
                  })
                }
              />
            </label>
          ))}
        </div>
      </Card>
      <Card title="Approval rules for reps">
        <div className="space-y-4">
          <label className="block max-w-xs">
            <span className="label">Adjustments of this many units or more need approval</span>
            <input
              className="input"
              type="number"
              min={1}
              value={data.settings.approvalThreshold}
              onChange={(e) =>
                update((d) => {
                  d.settings.approvalThreshold = Math.max(1, Number(e.target.value));
                })
              }
            />
          </label>
          {(
            [
              ["approveWriteOffs", "All write-offs (damaged / expired) need approval"],
              ["approveExports", "All raw-material exports need approval"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={data.settings[k]}
                onChange={(e) =>
                  update((d) => {
                    d.settings[k] = e.target.checked;
                  })
                }
              />
              {label}
            </label>
          ))}
          <p className="text-xs text-slate-500">
            Admins are never asked for approval. Changes save immediately.
          </p>
        </div>
      </Card>
      <Card title="Demo data">
        <p className="mb-4 text-sm text-slate-600">
          Data is currently stored in this browser. Resetting restores the original sample data and removes
          everything you&apos;ve added.
        </p>
        <label className="mb-4 flex items-start gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={data.settings.demoTopUp !== false}
            onChange={(e) =>
              update((d) => {
                d.settings.demoTopUp = e.target.checked;
              })
            }
          />
          <span>
            Fill in sample counter sales for days the app wasn&apos;t opened, so the dashboard is never empty.
            <span className="block text-xs text-slate-500">Turn this off once you start entering real sales.</span>
          </span>
        </label>
        <button
          className="btn-danger"
          onClick={() => {
            if (confirm("Reset all data to the demo sample?")) resetDemo();
          }}
        >
          Reset demo data
        </button>
      </Card>
    </div>
  );
}
