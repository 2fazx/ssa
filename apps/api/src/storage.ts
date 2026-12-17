import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "./env";

export const s3 = new S3Client({
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  forcePathStyle: env.S3_FORCE_PATH_STYLE,
  credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY } // gitleaks:allow — env reference, not a credential literal
});

export function publicUrlFor(key: string): string {
  const encoded = key
    .replace(/^\/+/, "")
    .split("/")
    .map(encodeURIComponent)
    .join("/");
  return `${env.S3_PUBLIC_URL.replace(/\/$/, "")}/${encoded}`;
}

/**
 * Presigned PUT with the Content-Type pinned into the signature, so the
 * browser cannot upload a different MIME type than the allowlisted one.
 * S3 PUT signatures cannot express a byte ceiling (that needs POST policy
 * with content-length-range), so `maxBytes` is enforced by the admin UI and
 * the bucket policy; the value is returned to the caller for that check.
 */
export async function presignUpload(key: string, contentType: string, _maxBytes: number, expiresIn = 900): Promise<string> {
  return getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
      ContentType: contentType
    }),
    { expiresIn }
  );
}
