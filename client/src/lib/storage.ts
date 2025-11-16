import { BUILT_IN_FORGE_API_URL, FRONTEND_FORGE_API_KEY } from "@/const";

export async function storagePut(
  fileKey: string,
  data: Uint8Array | Buffer | string | ArrayBuffer,
  contentType?: string
): Promise<{ url: string; key: string }> {
  const formData = new FormData();
  
  const blob = new Blob([data as any], { type: contentType || "application/octet-stream" });
  formData.append("file", blob, fileKey);
  formData.append("key", fileKey);
  if (contentType) {
    formData.append("contentType", contentType);
  }

  const response = await fetch(`${BUILT_IN_FORGE_API_URL}/storage/put`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${FRONTEND_FORGE_API_KEY}`,
    },
    body: formData,
  });

  if (!response.ok) {
    throw new Error(`Failed to upload file: ${response.statusText}`);
  }

  const result = await response.json() as any;
  return {
    url: result.url || result.publicUrl,
    key: result.key || fileKey,
  };
}

export async function storageGet(
  fileKey: string,
  expiresIn?: number
): Promise<{ url: string; key: string }> {
  const response = await fetch(`${BUILT_IN_FORGE_API_URL}/storage/get`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${FRONTEND_FORGE_API_KEY}`,
    },
    body: JSON.stringify({
      key: fileKey,
      expiresIn,
    }),
  });

  if (!response.ok) {
    throw new Error(`Failed to get file URL: ${response.statusText}`);
  }

  const result = await response.json() as any;
  return {
    url: result.url,
    key: fileKey,
  };
}
