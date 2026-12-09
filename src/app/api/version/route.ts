export const dynamic = "force-dynamic";
export function GET() {
  const value = process.env.STUDIO_BUILD_REVISION;
  return Response.json(
    {
      service: "ai-content-studio",
      runtimeFix: "request-scoped-db-v1",
      revision: value && /^[a-f0-9]{40}$/.test(value) ? value : null,
      build: process.env.STUDIO_BUILD_TIME ?? null,
      worktreeDirty:
        process.env.STUDIO_BUILD_DIRTY === "true"
          ? true
          : process.env.STUDIO_BUILD_DIRTY === "false"
            ? false
            : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
