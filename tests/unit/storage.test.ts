import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, onTestFinished } from "vitest";
import { getStorage, LocalFileStorage, S3FileStorage, s3ConfigFromEnv, type S3Config } from "@/lib/storage";

const config: S3Config = {
  bucket: "uploads",
  region: "auto",
  accessKeyId: "test-key",
  secretAccessKey: "test-secret",
  forcePathStyle: false,
};

/** Stands in for S3Client: keeps objects in a Map and records every command it was sent. */
function fakeS3() {
  const objects = new Map<string, Uint8Array>();
  const sent: unknown[] = [];
  const notFound = (name: string) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: 404 } });
  const client = {
    async send(command: unknown) {
      sent.push(command);
      if (command instanceof PutObjectCommand) {
        objects.set(`${command.input.Bucket}/${command.input.Key}`, command.input.Body as Uint8Array);
        return {};
      }
      if (command instanceof GetObjectCommand) {
        const data = objects.get(`${command.input.Bucket}/${command.input.Key}`);
        if (!data) throw notFound("NoSuchKey");
        return { Body: { transformToByteArray: async () => data } };
      }
      if (command instanceof DeleteObjectCommand) {
        objects.delete(`${command.input.Bucket}/${command.input.Key}`);
        return {};
      }
      throw new Error("unexpected command");
    },
  };
  return { objects, sent, client: client as unknown as ConstructorParameters<typeof S3FileStorage>[1] };
}

describe("S3 file storage", () => {
  it("puts, gets and deletes objects under the given key", async () => {
    const s3 = fakeS3();
    const storage = new S3FileStorage(config, s3.client);

    await storage.put("project-1/file-1", new Uint8Array([1, 2, 3]));
    expect(s3.sent[0]).toBeInstanceOf(PutObjectCommand);
    expect((s3.sent[0] as PutObjectCommand).input).toMatchObject({ Bucket: "uploads", Key: "project-1/file-1" });
    expect(Array.from((await storage.get("project-1/file-1")) ?? [])).toEqual([1, 2, 3]);

    await storage.delete("project-1/file-1");
    expect(s3.sent.at(-1)).toBeInstanceOf(DeleteObjectCommand);
    expect(s3.objects.size).toBe(0);
  });

  it("returns null for a missing object and succeeds when deleting one", async () => {
    const storage = new S3FileStorage(config, fakeS3().client);
    expect(await storage.get("project-1/missing")).toBeNull();
    await expect(storage.delete("project-1/missing")).resolves.toBeUndefined();
  });

  it("treats a bare 404 as missing but lets other failures through", async () => {
    const failing = (error: unknown) =>
      new S3FileStorage(config, { send: async () => Promise.reject(error) } as unknown as ConstructorParameters<typeof S3FileStorage>[1]);
    const status = (code: number, name = "UnknownError") => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: code } });

    expect(await failing(status(404)).get("k")).toBeNull();
    await expect(failing(status(403, "AccessDenied")).get("k")).rejects.toThrow("AccessDenied");
    await expect(failing(status(500)).put("k", new Uint8Array([1]))).rejects.toThrow();
  });
});

describe("S3 file storage over HTTP", () => {
  /** A few lines of path-style S3: enough to run the real SDK end to end without a network. */
  async function startS3Server() {
    const objects = new Map<string, Buffer>();
    const requests: { method: string; url: string; authorization: string }[] = [];
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const url = (request.url ?? "").split("?")[0];
        requests.push({ method: request.method ?? "", url, authorization: request.headers.authorization ?? "" });
        if (request.method === "PUT") {
          objects.set(url, Buffer.concat(chunks));
          response.writeHead(200, { ETag: '"etag"' }).end();
        } else if (request.method === "GET" && objects.has(url)) {
          response.writeHead(200, { "Content-Type": "application/octet-stream" }).end(objects.get(url));
        } else if (request.method === "GET") {
          response
            .writeHead(404, { "Content-Type": "application/xml" })
            .end('<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>');
        } else {
          objects.delete(url);
          response.writeHead(204).end();
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    onTestFinished(() => void server.close());
    return { objects, requests, endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
  }

  it("round-trips bytes through the real SDK against an S3-compatible endpoint", async () => {
    const server = await startS3Server();
    const storage = new S3FileStorage({ ...config, endpoint: server.endpoint, forcePathStyle: true });
    const bytes = new Uint8Array([0, 255, 137, 80, 78, 71]);

    await storage.put("project-1/file-1", bytes);
    expect(server.requests[0]).toMatchObject({ method: "PUT", url: "/uploads/project-1/file-1" });
    expect(server.requests[0].authorization).toContain("Credential=test-key/");
    expect(Array.from(server.objects.get("/uploads/project-1/file-1") ?? [])).toEqual(Array.from(bytes));

    expect(Array.from((await storage.get("project-1/file-1")) ?? [])).toEqual(Array.from(bytes));
    expect(await storage.get("project-1/missing")).toBeNull();

    await storage.delete("project-1/file-1");
    await storage.delete("project-1/file-1");
    expect(server.objects.size).toBe(0);
    expect(await storage.get("project-1/file-1")).toBeNull();
  });
});

describe("storage driver selection", () => {
  const s3Env = { STORAGE_DRIVER: "s3", S3_BUCKET: "uploads", S3_ACCESS_KEY_ID: "key", S3_SECRET_ACCESS_KEY: "secret" };

  it("defaults to the local disk", () => {
    expect(getStorage({})).toBeInstanceOf(LocalFileStorage);
    expect(getStorage({ STORAGE_DRIVER: "local", UPLOAD_DIR: "./.data/x" })).toBeInstanceOf(LocalFileStorage);
  });

  it("returns S3 storage when STORAGE_DRIVER=s3 and reuses it for the same settings", () => {
    const storage = getStorage(s3Env);
    expect(storage).toBeInstanceOf(S3FileStorage);
    expect(getStorage({ ...s3Env })).toBe(storage);
    expect(getStorage({ ...s3Env, S3_BUCKET: "other" })).not.toBe(storage);
  });

  it("fills in defaults and reads the optional settings", () => {
    expect(s3ConfigFromEnv(s3Env)).toEqual({
      bucket: "uploads",
      region: "auto",
      accessKeyId: "key",
      secretAccessKey: "secret",
      endpoint: undefined,
      forcePathStyle: false,
    });
    expect(
      s3ConfigFromEnv({ ...s3Env, S3_REGION: "eu-west-1", S3_ENDPOINT: "https://account.r2.cloudflarestorage.com", S3_FORCE_PATH_STYLE: "true" }),
    ).toMatchObject({ region: "eu-west-1", endpoint: "https://account.r2.cloudflarestorage.com", forcePathStyle: true });
  });

  it("names every missing S3 variable", () => {
    expect(() => getStorage({ STORAGE_DRIVER: "s3" })).toThrow("STORAGE_DRIVER=s3 needs S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY.");
    expect(() => getStorage({ ...s3Env, S3_SECRET_ACCESS_KEY: " " })).toThrow("STORAGE_DRIVER=s3 needs S3_SECRET_ACCESS_KEY.");
  });

  it("rejects an unknown driver", () => {
    expect(() => getStorage({ STORAGE_DRIVER: "gcs" })).toThrow(/Unknown STORAGE_DRIVER "gcs"/);
  });
});
