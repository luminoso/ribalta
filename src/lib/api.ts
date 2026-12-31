export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** The sentence the server gives with every error. */
const reason = (data: unknown) =>
  typeof data === "object" && data && "error" in data && typeof data.error === "string"
    ? data.error
    : null;

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      ...(body === undefined
        ? {}
        : body instanceof Blob
          ? { headers: { "Content-Type": "application/octet-stream" }, body }
          : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError("The server could not be reached", 0);
  }
  const data: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok)
    throw new ApiError(reason(data) ?? `The server answered HTTP ${res.status}`, res.status);
  return data as T;
}
