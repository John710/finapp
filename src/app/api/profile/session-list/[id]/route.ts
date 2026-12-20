import { profileAuthApi } from "@/lib/profile";
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return profileAuthApi.DELETE_SESSION(request, (await params).id);
}
