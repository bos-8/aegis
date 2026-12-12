import {ownedFileDownloadResponse} from "@/server/file-download";
export async function GET(request: Request, {params}: {params: Promise<{uuid: string}>}) {
  return ownedFileDownloadResponse((await params).uuid, new URL(request.url).searchParams.get("version"));
}
