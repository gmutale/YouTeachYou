import {
  handleV1LessonAudioGet,
  handleV1LessonAudioPost,
} from "@/lib/tts/v1Handlers";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string; itemId: string }> },
) {
  const { id, courseId, itemId } = await context.params;
  return handleV1LessonAudioGet(req, id, courseId, itemId);
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string; itemId: string }> },
) {
  const { id, courseId, itemId } = await context.params;
  return handleV1LessonAudioPost(req, id, courseId, itemId);
}
