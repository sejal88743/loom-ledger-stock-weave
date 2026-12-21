export function handleSupabaseStatusRequest(): Response {
  const url = process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"] || "";
  const hasPublishable = Boolean(
    process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
  );
  const hasSecret = Boolean(
    process.env["SUPABASE_SECRET_KEY"] || process.env["SUPABASE_SERVICE_ROLE_KEY"],
  );
  const hasJwks = Boolean(process.env["SUPABASE_JWKS_URL"]);
  let projectHost = "";
  if (url) {
    try {
      projectHost = new URL(url).host;
    } catch {
      projectHost = "";
    }
  }
  return new Response(
    JSON.stringify({
      configured: Boolean(projectHost && hasPublishable),
      projectHost,
      hasPublishable,
      hasSecret,
      hasJwks,
    }),
    {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    },
  );
}
