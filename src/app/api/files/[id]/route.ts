import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import type { Upload } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { findUpload, resolvePortal } from "@/lib/services/portal";
import { getStorage } from "@/lib/storage";

/**
 * Downloads a file a client uploaded. Access is either a live portal token
 * (`?token=`, limited to that project) or a signed-in agency user (limited to
 * that agency). Unknown ids and other tenants' files both return 404.
 */
export async function GET(request: NextRequest, context: RouteContext<"/api/files/[id]">): Promise<Response> {
  const { id } = await context.params;
  const db = await getDb();
  const token = request.nextUrl.searchParams.get("token");

  let upload: Upload | null = null;
  if (token) {
    const access = await resolvePortal(db, token);
    if (access.ok) upload = await findUpload(db, id, { projectId: access.project.id });
  } else {
    const session = await getCurrentUser();
    if (session) upload = await findUpload(db, id, { agencyId: session.agency.id });
  }
  if (!upload) return new Response("Not found", { status: 404 });

  const data = await getStorage().get(upload.storageKey);
  if (!data) return new Response("Not found", { status: 404 });

  return new Response(new Uint8Array(data), {
    headers: {
      // Always a download with a generic type: an uploaded HTML or SVG file must never render on this origin.
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(upload.fileName)}`,
      "Content-Length": String(data.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
