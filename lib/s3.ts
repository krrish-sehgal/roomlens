import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export type ModelEntry = {
  key: string;
  name: string;
  size: number;
  lastModified: string | null;
  url: string;
};

const MODEL_EXT = /\.(glb|gltf)$/i;
const PRESIGN_EXPIRY = 60 * 60; // 1 hour

function env(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : undefined;
}

export function s3Config() {
  return {
    region: env("AWS_REGION") ?? "us-east-1",
    bucket: env("S3_BUCKET"),
    prefix: env("S3_MODELS_PREFIX") ?? "models/",
    endpoint: env("S3_ENDPOINT"),
    publicBase: env("S3_PUBLIC_BASE_URL"),
    accessKeyId: env("AWS_ACCESS_KEY_ID"),
    secretAccessKey: env("AWS_SECRET_ACCESS_KEY"),
  };
}

export function s3Configured(): boolean {
  const c = s3Config();
  return Boolean(c.bucket);
}

let cachedClient: S3Client | null = null;

function client(): S3Client {
  if (cachedClient) return cachedClient;
  const c = s3Config();
  const hasEnvKeys = Boolean(c.accessKeyId && c.secretAccessKey);
  cachedClient = new S3Client({
    region: c.region,
    ...(c.endpoint ? { endpoint: c.endpoint, forcePathStyle: true } : {}),
    // With no explicit keys, the SDK uses the standard chain — shared config
    // profiles (~/.aws, i.e. `aws configure`/SSO), env vars, or an IAM role.
    ...(hasEnvKeys
      ? {
          credentials: {
            accessKeyId: c.accessKeyId as string,
            secretAccessKey: c.secretAccessKey as string,
          },
        }
      : {}),
  });
  return cachedClient;
}

function sanitize(fileName: string): string {
  const base = fileName.replace(/^.*[\\/]/, "").replace(/[^A-Za-z0-9._-]+/g, "-");
  return base.replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 120) || "model.glb";
}

export function makeKey(fileName: string): string {
  const c = s3Config();
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  const clean = sanitize(fileName);
  const prefix = c.prefix.endsWith("/") ? c.prefix : `${c.prefix}/`;
  return `${prefix}${stamp}-${rand}-${clean}`;
}

export function publicUrl(key: string): string {
  const c = s3Config();
  if (c.publicBase) {
    return `${c.publicBase.replace(/\/$/, "")}/${key}`;
  }
  return `https://${c.bucket}.s3.${c.region}.amazonaws.com/${encodeURI(key)}`;
}

export async function presignGet(key: string): Promise<string> {
  const c = s3Config();
  if (c.publicBase) return publicUrl(key);
  return getSignedUrl(client(), new GetObjectCommand({ Bucket: c.bucket, Key: key }), {
    expiresIn: PRESIGN_EXPIRY,
  });
}

export async function presignPut(
  key: string,
  contentType: string,
): Promise<string> {
  const c = s3Config();
  return getSignedUrl(
    client(),
    new PutObjectCommand({
      Bucket: c.bucket,
      Key: key,
      ContentType: contentType,
    }),
    { expiresIn: PRESIGN_EXPIRY },
  );
}

export async function listModels(): Promise<ModelEntry[]> {
  const c = s3Config();
  const out = await client().send(
    new ListObjectsV2Command({ Bucket: c.bucket, Prefix: c.prefix }),
  );
  const contents = out.Contents ?? [];
  const entries = await Promise.all(
    contents
      .filter((o) => o.Key && MODEL_EXT.test(o.Key))
      .map(async (o) => {
        const key = o.Key as string;
        const name = key.split("/").pop() ?? key;
        return {
          key,
          name,
          size: o.Size ?? 0,
          lastModified: o.LastModified ? o.LastModified.toISOString() : null,
          url: await presignGet(key),
        } satisfies ModelEntry;
      }),
  );
  return entries.sort((a, b) =>
    (b.lastModified ?? "").localeCompare(a.lastModified ?? ""),
  );
}

export async function deleteModel(key: string): Promise<void> {
  const c = s3Config();
  await client().send(
    new DeleteObjectCommand({ Bucket: c.bucket, Key: key }),
  );
}
