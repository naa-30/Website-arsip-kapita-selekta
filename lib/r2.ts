import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const LOCAL_STORAGE_ROOT = path.join(process.cwd(), ".local-storage");

const r2AccountId = process.env.R2_ACCOUNT_ID?.trim();
const r2AccessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
const r2SecretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
const r2BucketName = process.env.R2_BUCKET_NAME?.trim();
const r2EndpointOverride = process.env.R2_ENDPOINT?.trim();

export function isR2Configured(): boolean {
  return Boolean(
    (r2EndpointOverride || r2AccountId) &&
      r2AccessKeyId &&
      r2SecretAccessKey &&
      r2BucketName,
  );
}

let cachedClient: S3Client | null = null;

export function getR2Client(): S3Client {
  if (!isR2Configured()) {
    throw new Error(
      "Cloudflare R2 belum dikonfigurasi. Lengkapi R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, dan R2_BUCKET_NAME.",
    );
  }

  if (!cachedClient) {
    const endpoint =
      r2EndpointOverride ||
      `https://${r2AccountId}.r2.cloudflarestorage.com`;

    cachedClient = new S3Client({
      region: "auto",
      endpoint,
      credentials: {
        accessKeyId: r2AccessKeyId!,
        secretAccessKey: r2SecretAccessKey!,
      },
    });
  }

  return cachedClient;
}

export function isSafeObjectKey(key: string): boolean {
  return /^modules\/[a-zA-Z0-9._-]+$/.test(key) && !key.includes("..");
}

export async function uploadBufferToR2(params: {
  key: string;
  body: Uint8Array;
  contentType: string;
}): Promise<void> {
  const client = getR2Client();
  await client.send(
    new PutObjectCommand({
      Bucket: r2BucketName!,
      Key: params.key,
      Body: params.body,
      ContentType: params.contentType,
    }),
  );
}

export async function getObjectFromR2(key: string): Promise<{
  bytes: Uint8Array;
  contentType?: string;
}> {
  const client = getR2Client();
  const response = await client.send(
    new GetObjectCommand({
      Bucket: r2BucketName!,
      Key: key,
    }),
  );

  if (!response.Body) {
    throw new Error("Berkas tidak ditemukan di Cloudflare R2.");
  }

  const bytes = await response.Body.transformToByteArray();
  return {
    bytes,
    contentType: response.ContentType,
  };
}

export async function deleteObjectFromR2(key: string): Promise<void> {
  if (!isR2Configured() || !isSafeObjectKey(key)) return;
  const client = getR2Client();
  await client.send(
    new DeleteObjectCommand({
      Bucket: r2BucketName!,
      Key: key,
    }),
  );
}

function resolveLocalPath(key: string): string {
  if (!isSafeObjectKey(key)) {
    throw new Error("Path berkas tidak valid.");
  }
  const fullPath = path.resolve(LOCAL_STORAGE_ROOT, key);
  if (!fullPath.startsWith(path.resolve(LOCAL_STORAGE_ROOT))) {
    throw new Error("Path berkas tidak valid.");
  }
  return fullPath;
}

export async function saveToLocalFallback(
  key: string,
  body: Uint8Array,
): Promise<void> {
  const targetPath = resolveLocalPath(key);
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, body);
}

export async function readFromLocalFallback(key: string): Promise<Uint8Array | null> {
  try {
    const targetPath = resolveLocalPath(key);
    const buf = await readFile(targetPath);
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

export async function deleteFromLocalFallback(key: string): Promise<void> {
  try {
    const targetPath = resolveLocalPath(key);
    await unlink(targetPath);
  } catch {
    // Ignore missing local file
  }
}
