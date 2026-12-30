import {
  handleV1CourseAudioGet,
  handleV1CourseAudioPost,
} from "@/lib/tts/v1Handlers";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleV1CourseAudioGet(req, id, courseId);
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; courseId: string }> },
) {
  const { id, courseId } = await context.params;
  return handleV1CourseAudioPost(req, id, courseId);
}
