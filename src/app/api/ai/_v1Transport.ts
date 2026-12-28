import * as learningPathsIdRoute from "@/app/api/v1/learning-paths/[id]/route";
import * as learningPathsRoute from "@/app/api/v1/learning-paths/route";
import * as quizIdRoute from "@/app/api/v1/quizzes/[quizId]/route";
import * as courseDiscussionRoute from "@/app/api/v1/universities/[id]/courses/[courseId]/discussion-settings/route";
import * as itemIdRoute from "@/app/api/v1/universities/[id]/courses/[courseId]/items/[itemId]/route";
import * as itemsReorderRoute from "@/app/api/v1/universities/[id]/courses/[courseId]/items/reorder/route";
import * as itemsRoute from "@/app/api/v1/universities/[id]/courses/[courseId]/items/route";
import * as quizzesRoute from "@/app/api/v1/universities/[id]/courses/[courseId]/quizzes/route";
import * as courseIdRoute from "@/app/api/v1/universities/[id]/courses/[courseId]/route";
import * as translationsRoute from "@/app/api/v1/universities/[id]/courses/[courseId]/translations/route";
import * as coursesReorderRoute from "@/app/api/v1/universities/[id]/courses/reorder/route";
import * as coursesRoute from "@/app/api/v1/universities/[id]/courses/route";
import * as enrolmentsRoute from "@/app/api/v1/universities/[id]/enrolments/route";
import * as publishRoute from "@/app/api/v1/universities/[id]/publish/route";
import * as universityIdRoute from "@/app/api/v1/universities/[id]/route";
import * as studentsRoute from "@/app/api/v1/universities/[id]/students/route";
import * as universitiesRoute from "@/app/api/v1/universities/route";
import * as uploadsRoute from "@/app/api/v1/uploads/route";
import { apiErrorResponse } from "@/lib/apiV1";
import {
  createHttpApiTransport,
  type AgentApiTransport,
} from "@/lib/ai/runner";

type RouteHandler<P extends Record<string, string>> = (
  req: Request,
  context: { params: Promise<P> },
) => Promise<Response>;

type RouteModule<P extends Record<string, string>> = Partial<
  Record<"GET" | "POST" | "PATCH" | "PUT" | "DELETE", RouteHandler<P>>
>;

/**
 * Dispatches real HTTP Request objects directly into the `/api/v1/...` route
 * handlers (so every call executes `handleApiV1`, Bearer token verification,
 * scope checks, rate limiting, idempotency, build-token guardrails, and audit
 * logging without loopback/proxy networking hazards). When
 * `YTY_INTERNAL_API_BASE_URL` is set, uses standard `fetch` instead.
 */
export function createServerV1Transport(): AgentApiTransport {
  const externalBase = (process.env.YTY_INTERNAL_API_BASE_URL ?? "").trim();
  if (externalBase) {
    return createHttpApiTransport(externalBase);
  }

  return async (apiPath, init) => {
    const method = init.method.toUpperCase() as
      | "GET"
      | "POST"
      | "PATCH"
      | "PUT"
      | "DELETE";
    const fullUrl = new URL(apiPath, "http://localhost");
    const pathname = fullUrl.pathname;
    const req = new Request(fullUrl.toString(), {
      method,
      headers: init.headers,
      ...(init.body !== undefined ? { body: init.body } : {}),
    });

    const invoke = async <P extends Record<string, string>>(
      mod: RouteModule<P>,
      params: P,
    ): Promise<Response> => {
      const fn = mod[method];
      if (!fn) {
        return apiErrorResponse(
          405,
          "METHOD_NOT_ALLOWED",
          `Method ${method} is not allowed on ${pathname}.`,
        );
      }
      return fn(req, { params: Promise.resolve(params) });
    };

    const invokeStatic = async (
      mod: Partial<
        Record<
          "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
          (req: Request) => Promise<Response>
        >
      >,
    ): Promise<Response> => {
      const fn = mod[method];
      if (!fn) {
        return apiErrorResponse(
          405,
          "METHOD_NOT_ALLOWED",
          `Method ${method} is not allowed on ${pathname}.`,
        );
      }
      return fn(req);
    };

    if (pathname === "/api/v1/universities") {
      return invokeStatic(universitiesRoute);
    }
    if (pathname === "/api/v1/uploads") {
      return invokeStatic(uploadsRoute);
    }
    if (pathname === "/api/v1/learning-paths") {
      return invokeStatic(learningPathsRoute);
    }

    let m: RegExpExecArray | null;

    if ((m = /^\/api\/v1\/learning-paths\/([^/]+)$/.exec(pathname))) {
      return invoke(learningPathsIdRoute, {
        id: decodeURIComponent(m[1]),
      });
    }
    if ((m = /^\/api\/v1\/quizzes\/([^/]+)$/.exec(pathname))) {
      return invoke(quizIdRoute, {
        quizId: decodeURIComponent(m[1]),
      });
    }
    if ((m = /^\/api\/v1\/universities\/([^/]+)$/.exec(pathname))) {
      return invoke(universityIdRoute, {
        id: decodeURIComponent(m[1]),
      });
    }
    if ((m = /^\/api\/v1\/universities\/([^/]+)\/publish$/.exec(pathname))) {
      return invoke(publishRoute, {
        id: decodeURIComponent(m[1]),
      });
    }
    if ((m = /^\/api\/v1\/universities\/([^/]+)\/students$/.exec(pathname))) {
      return invoke(studentsRoute, {
        id: decodeURIComponent(m[1]),
      });
    }
    if ((m = /^\/api\/v1\/universities\/([^/]+)\/enrolments$/.exec(pathname))) {
      return invoke(enrolmentsRoute, {
        id: decodeURIComponent(m[1]),
      });
    }
    if ((m = /^\/api\/v1\/universities\/([^/]+)\/courses$/.exec(pathname))) {
      return invoke(coursesRoute, {
        id: decodeURIComponent(m[1]),
      });
    }
    if (
      (m = /^\/api\/v1\/universities\/([^/]+)\/courses\/reorder$/.exec(
        pathname,
      ))
    ) {
      return invoke(coursesReorderRoute, {
        id: decodeURIComponent(m[1]),
      });
    }
    if (
      (m = /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)$/.exec(
        pathname,
      ))
    ) {
      return invoke(courseIdRoute, {
        id: decodeURIComponent(m[1]),
        courseId: decodeURIComponent(m[2]),
      });
    }
    if (
      (m = /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/items$/.exec(
        pathname,
      ))
    ) {
      return invoke(itemsRoute, {
        id: decodeURIComponent(m[1]),
        courseId: decodeURIComponent(m[2]),
      });
    }
    if (
      (m =
        /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/items\/reorder$/.exec(
          pathname,
        ))
    ) {
      return invoke(itemsReorderRoute, {
        id: decodeURIComponent(m[1]),
        courseId: decodeURIComponent(m[2]),
      });
    }
    if (
      (m =
        /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/items\/([^/]+)$/.exec(
          pathname,
        ))
    ) {
      return invoke(itemIdRoute, {
        id: decodeURIComponent(m[1]),
        courseId: decodeURIComponent(m[2]),
        itemId: decodeURIComponent(m[3]),
      });
    }
    if (
      (m = /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/quizzes$/.exec(
        pathname,
      ))
    ) {
      return invoke(quizzesRoute, {
        id: decodeURIComponent(m[1]),
        courseId: decodeURIComponent(m[2]),
      });
    }
    if (
      (m =
        /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/translations$/.exec(
          pathname,
        ))
    ) {
      return invoke(translationsRoute, {
        id: decodeURIComponent(m[1]),
        courseId: decodeURIComponent(m[2]),
      });
    }
    if (
      (m =
        /^\/api\/v1\/universities\/([^/]+)\/courses\/([^/]+)\/discussion-settings$/.exec(
          pathname,
        ))
    ) {
      return invoke(courseDiscussionRoute, {
        id: decodeURIComponent(m[1]),
        courseId: decodeURIComponent(m[2]),
      });
    }

    return apiErrorResponse(
      403,
      "BUILD_ACTION_FORBIDDEN",
      `The path "${pathname}" is not allowed for prompt-to-build.`,
    );
  };
}
