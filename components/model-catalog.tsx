"use client";

import Link from "next/link";
import type { CatalogModel } from "@/lib/catalog-client";

function CubeIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M12 3 3 8v8l9 5 9-5V8l-9-5Z" strokeLinejoin="round" />
      <path d="M3 8l9 5 9-5M12 13v8" strokeLinejoin="round" />
    </svg>
  );
}

export default function ModelCatalog({
  models,
  selectedKey,
  onSelect,
  loading,
  configured,
}: {
  models: CatalogModel[];
  selectedKey: string | null;
  onSelect: (model: CatalogModel) => void;
  loading: boolean;
  configured: boolean;
}) {
  return (
    <div className="mt-4">
      <div className="flex items-center gap-3">
        <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
          Catalogue
        </span>
        <span className="h-px flex-1 bg-line" />
        <Link
          href="/admin"
          className="text-xs text-muted transition hover:text-accent"
        >
          + Manage models
        </Link>
      </div>

      <div className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
        {models.map((model) => {
          const active = model.key === selectedKey;
          return (
            <button
              key={model.key}
              onClick={() => onSelect(model)}
              className={`group flex w-40 shrink-0 items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition ${
                active
                  ? "border-accent bg-accent-soft"
                  : "border-line bg-panel hover:border-accent/60"
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  active ? "bg-accent text-background" : "bg-panel-2 text-accent"
                }`}
              >
                <CubeIcon />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm text-foreground">
                  {model.name}
                </span>
                <span className="block text-[11px] text-muted">
                  {model.builtin ? "Built-in" : "S3"}
                </span>
              </span>
            </button>
          );
        })}

        {models.length === 0 && (
          <div className="flex h-[58px] flex-1 items-center justify-center rounded-2xl border border-dashed border-line px-4 text-xs text-muted">
            {loading ? "Loading models…" : "No models yet — add some in admin."}
          </div>
        )}
      </div>

      {!configured && !loading && (
        <p className="mt-2 text-[11px] text-muted">
          S3 not connected — showing the built-in model.{" "}
          <Link href="/admin" className="text-accent hover:underline">
            Connect S3
          </Link>{" "}
          to add your own GLBs.
        </p>
      )}
    </div>
  );
}
