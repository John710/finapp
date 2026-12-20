/** Per-attempt avatar files: publish after writing, remove only proved owner filenames. */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { rasterContentType } from "@/lib/image-content";
import { AVATAR_MAX_BYTES, ProfileError } from "@/lib/profile-contract";

const extensions: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};
const ownerPrefix = (id: string | number) =>
  createHash("sha256").update(String(id)).digest("hex").slice(0, 32) + "-";
export function createAvatarStore(directory: () => string, urlPrefix = "/api/profile/avatar/") {
  return {
    async prepare(id: string | number, request: Request): Promise<string> {
      const form = await request.formData().catch(() => null),
        file = form?.get("file");
      if (!(file instanceof File) || file.size < 1 || file.size > AVATAR_MAX_BYTES)
        throw new ProfileError(400);
      const bytes = Buffer.from(await file.arrayBuffer()),
        type = rasterContentType(bytes);
      if (!type || !extensions[type]) throw new ProfileError(400);
      const filename = `${ownerPrefix(id)}${randomUUID()}.${extensions[type]}`;
      await mkdir(directory(), { recursive: true });
      const destination = path.join(directory(), filename);
      const handle = await open(destination, "wx");
      try {
        await handle.writeFile(bytes);
      } catch (error) {
        await rm(destination, { force: true });
        throw error;
      } finally {
        await handle.close();
      }
      return urlPrefix + filename;
    },
    async remove(id: string | number, url: string | null | undefined) {
      if (!url?.startsWith(urlPrefix)) return;
      const name = url.slice(urlPrefix.length).split("?")[0] ?? "";
      const own = name.startsWith(ownerPrefix(id)) || name.startsWith(`${id}.`);
      if (own && /^[A-Za-z0-9_-]+\.(png|jpg|webp|gif)$/.test(name))
        await rm(path.join(directory(), name), { force: true }).catch(() => {});
    },
    async read(id: string | number, filename: string, currentUrl: string | null) {
      if (
        currentUrl !== urlPrefix + filename ||
        !filename.startsWith(ownerPrefix(id)) ||
        !/^[a-z0-9-]+\.(png|jpg|webp|gif)$/.test(filename)
      )
        throw new ProfileError(404);
      const bytes = await readFile(path.join(directory(), filename)).catch(() => null);
      if (!bytes) throw new ProfileError(404);
      const type = rasterContentType(bytes);
      if (!type) throw new ProfileError(404);
      return new Response(new Uint8Array(bytes), {
        headers: {
          "content-type": type,
          "x-content-type-options": "nosniff",
          "cache-control": "private, no-cache",
        },
      });
    },
  };
}
