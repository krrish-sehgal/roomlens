"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

type ApiModel = {
  key: string;
  name: string;
  size: number;
  lastModified: string | null;
  url: string;
};

type ConfigState = {
  loaded: boolean;
  configured: boolean;
  adminRequired: boolean;
  models: ApiModel[];
  error: string | null;
};

type Upload = {
  id: string;
  name: string;
  progress: number;
  status: "uploading" | "done" | "error";
  message?: string;
};

const PASSWORD_KEY = "stanza-admin-pw";

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AdminPage() {
  const [password, setPassword] = useState("");
  const [cfg, setCfg] = useState<ConfigState>({
    loaded: false,
    configured: false,
    adminRequired: false,
    models: [],
    error: null,
  });
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem(PASSWORD_KEY);
    if (saved) setPassword(saved);
  }, []);

  const adminHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = {};
    if (password) h["x-admin-password"] = password;
    return h;
  }, [password]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/models", { cache: "no-store" });
      const json = (await res.json()) as {
        configured: boolean;
        admin: boolean;
        models: ApiModel[];
        error?: string;
      };
      setCfg({
        loaded: true,
        configured: json.configured,
        adminRequired: json.admin,
        models: json.models ?? [],
        error: json.error ?? null,
      });
    } catch {
      setCfg((c) => ({
        ...c,
        loaded: true,
        error: "Couldn't reach the model service.",
      }));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rememberPassword = (value: string) => {
    setPassword(value);
    if (value) sessionStorage.setItem(PASSWORD_KEY, value);
    else sessionStorage.removeItem(PASSWORD_KEY);
  };

  const putWithProgress = (
    url: string,
    contentType: string,
    file: File,
    onProgress: (pct: number) => void,
  ): Promise<void> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", url);
      xhr.setRequestHeader("content-type", contentType);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else
          reject(
            new Error(
              `S3 rejected the upload (${xhr.status}). Check bucket CORS allows PUT from ${window.location.origin}.`,
            ),
          );
      };
      xhr.onerror = () =>
        reject(new Error("Network error uploading to S3 (check CORS)."));
      xhr.send(file);
    });

  const uploadFile = async (file: File) => {
    const id = `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setUploads((u) => [
      { id, name: file.name, progress: 0, status: "uploading" },
      ...u,
    ]);
    try {
      const res = await fetch("/api/models/presign", {
        method: "POST",
        headers: { "content-type": "application/json", ...adminHeaders() },
        body: JSON.stringify({ fileName: file.name, contentType: file.type }),
      });
      const json = (await res.json()) as {
        uploadUrl?: string;
        contentType?: string;
        error?: string;
      };
      if (!res.ok || !json.uploadUrl) {
        throw new Error(json.error ?? `presign failed (${res.status})`);
      }
      await putWithProgress(json.uploadUrl, json.contentType ?? "model/gltf-binary", file, (pct) =>
        setUploads((u) => u.map((x) => (x.id === id ? { ...x, progress: pct } : x))),
      );
      setUploads((u) =>
        u.map((x) =>
          x.id === id ? { ...x, progress: 100, status: "done" } : x,
        ),
      );
    } catch (err) {
      setUploads((u) =>
        u.map((x) =>
          x.id === id
            ? { ...x, status: "error", message: err instanceof Error ? err.message : String(err) }
            : x,
        ),
      );
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    const glbs = Array.from(files).filter((f) => /\.(glb|gltf)$/i.test(f.name));
    if (!glbs.length) {
      setNote("Pick a .glb or .gltf file.");
      return;
    }
    setNote(null);
    for (const f of glbs) {
      await uploadFile(f);
    }
    await load();
  };

  const remove = async (key: string) => {
    setNote(null);
    try {
      const res = await fetch("/api/models", {
        method: "DELETE",
        headers: { "content-type": "application/json", ...adminHeaders() },
        body: JSON.stringify({ key }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? `delete failed (${res.status})`);
      await load();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setNote("Link copied (expires in ~1 hour).");
    } catch {
      setNote("Couldn't copy — select the link manually.");
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-accent">
            Catalog admin
          </p>
          <h1 className="mt-1 font-display text-3xl">3D models</h1>
          <p className="mt-1 text-sm text-muted">
            Upload <code className="text-foreground">.glb</code> files — they go
            straight to S3 and appear in the studio catalogue.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:text-foreground"
          >
            Open studio
          </Link>
          <button
            onClick={() => void load()}
            className="rounded-full border border-line px-4 py-1.5 text-xs text-muted transition hover:text-foreground"
          >
            Refresh
          </button>
        </div>
      </header>

      {cfg.loaded && !cfg.configured && (
        <div className="mt-6 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-5 text-sm text-amber-200">
          <p className="font-medium">S3 isn&apos;t connected yet.</p>
          <p className="mt-1 text-amber-200/80">
            Add these to <code>.env.local</code> and restart the dev server:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-black/30 p-3 text-xs leading-relaxed text-amber-100">
{`AWS_REGION=ap-south-1
S3_BUCKET=your-bucket
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
# optional
# S3_MODELS_PREFIX=models/
# S3_PUBLIC_BASE_URL=https://cdn.example.com
ADMIN_PASSWORD=change-me`}
          </pre>
          <p className="mt-3 text-amber-200/80">
            Bucket needs CORS allowing <code>PUT</code> and <code>GET</code> from{" "}
            <code>{typeof window !== "undefined" ? window.location.origin : "this origin"}</code>.
          </p>
        </div>
      )}

      {cfg.adminRequired && (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-panel p-4">
          <label className="text-sm text-muted">Admin password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => rememberPassword(e.target.value)}
            placeholder="ADMIN_PASSWORD"
            className="flex-1 rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm text-foreground outline-none focus:border-accent"
          />
          <span className="text-xs text-muted">
            {password ? "Saved for this session" : "Required to upload / delete"}
          </span>
        </div>
      )}

      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={`mt-6 flex cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed p-10 text-center transition ${
          dragging ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-accent/60"
        }`}
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M12 16V4m0 0L7 9m5-5 5 5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" strokeLinecap="round" />
          </svg>
        </span>
        <span className="font-display text-lg">Drop .glb models here</span>
        <span className="text-sm text-muted">or click to choose files</span>
        <input
          ref={fileRef}
          type="file"
          accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
          multiple
          className="sr-only"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      {note && (
        <p className="mt-3 rounded-xl bg-panel-2 px-4 py-2 text-sm text-accent">{note}</p>
      )}
      {cfg.error && (
        <p className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-300">
          {cfg.error}
        </p>
      )}

      {uploads.length > 0 && (
        <div className="mt-6 space-y-2">
          {uploads.map((u) => (
            <div key={u.id} className="rounded-2xl border border-line bg-panel p-3">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-foreground">{u.name}</span>
                <span
                  className={`shrink-0 text-xs ${
                    u.status === "error"
                      ? "text-red-300"
                      : u.status === "done"
                        ? "text-emerald-300"
                        : "text-muted"
                  }`}
                >
                  {u.status === "error" ? "failed" : u.status === "done" ? "uploaded" : `${u.progress}%`}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-panel-2">
                <div
                  className={`h-full transition-all ${
                    u.status === "error" ? "bg-red-400" : "bg-accent"
                  }`}
                  style={{ width: `${u.progress}%` }}
                />
              </div>
              {u.message && (
                <p className="mt-1 text-xs text-red-300">{u.message}</p>
              )}
            </div>
          ))}
        </div>
      )}

      <section className="mt-10">
        <div className="flex items-center gap-3">
          <h2 className="font-display text-xl">Catalogue</h2>
          <span className="rounded-full bg-panel-2 px-3 py-0.5 text-xs text-muted">
            {cfg.models.length} model{cfg.models.length === 1 ? "" : "s"}
          </span>
          <span className="h-px flex-1 bg-line" />
        </div>

        {cfg.loaded && cfg.configured && cfg.models.length === 0 && (
          <p className="mt-6 rounded-2xl border border-line bg-panel p-6 text-sm text-muted">
            No models yet. Upload your first <code>.glb</code> above.
          </p>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {cfg.models.map((m) => (
            <div
              key={m.key}
              className="flex items-center gap-3 rounded-2xl border border-line bg-panel p-4"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-panel-2 text-accent">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M12 3 3 8v8l9 5 9-5V8l-9-5Z" strokeLinejoin="round" />
                  <path d="M3 8l9 5 9-5M12 13v8" strokeLinejoin="round" />
                </svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-foreground">{m.name}</p>
                <p className="text-xs text-muted">
                  {formatBytes(m.size)}
                  {m.lastModified
                    ? ` · ${new Date(m.lastModified).toLocaleDateString()}`
                    : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={() => void copy(m.url)}
                  className="rounded-full border border-line px-3 py-1.5 text-xs text-muted transition hover:text-foreground"
                >
                  Copy link
                </button>
                <button
                  onClick={() => void remove(m.key)}
                  className="rounded-full border border-red-500/30 px-3 py-1.5 text-xs text-red-300 transition hover:bg-red-500/10"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
