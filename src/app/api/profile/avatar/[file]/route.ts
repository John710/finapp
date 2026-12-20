import { profileApi } from "@/lib/profile";
export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  return profileApi.GET_AVATAR(request, (await params).file);
}
