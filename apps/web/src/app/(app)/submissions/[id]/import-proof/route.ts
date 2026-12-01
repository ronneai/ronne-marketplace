import { connection } from "next/server";
import { importPermissionProof } from "@/server/domains/imports/actions/imports";
import { ImportError } from "@/server/domains/imports/exceptions/errors";
import { apiRoute } from "@/server/http/api-route";

/** What each proof's bytes were read as (154), and the type it's sent with: never HTML or SVG. */
const TYPES: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  txt: "text/plain; charset=utf-8",
};

/**
 * A permission note's proof (154): root's and the item's moderators' to download. Always as a
 * download, with the type its bytes were read as and `nosniff`, so a text file holding markup is
 * never shown as a page.
 */
export const GET = apiRoute(
  "/submissions/[id]/import-proof",
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    await connection();
    const { id } = await params;
    try {
      const proof = await importPermissionProof(request.headers, id);
      if (!proof) return new Response(null, { status: 404 });
      return new Response(Buffer.from(proof.bytes), {
        headers: {
          "content-type": TYPES[proof.extension] ?? "application/octet-stream",
          "content-disposition": `attachment; filename="permission-proof.${proof.extension}"`,
          "x-content-type-options": "nosniff",
          "cache-control": "private, no-store",
        },
      });
    } catch (error) {
      if (error instanceof ImportError) return new Response(null, { status: 404 });
      throw error;
    }
  },
);
