const DEFAULT_PUBLIC_SUPABASE_URL = "https://qxsihbxefbgdqyjbybjn.supabase.co";
const DEFAULT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_BTbR4HWM8_WWNBUtUTG3PQ_EVmyf9F0";

export function handleSupabaseStatusRequest(): Response {
  const rawUrl = (
    process.env["SUPABASE_URL"] ||
    process.env["VITE_SUPABASE_URL"] ||
    DEFAULT_PUBLIC_SUPABASE_URL
  ).trim();
  const rawPublishable = (
    process.env["SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
    DEFAULT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ).trim();
  const isSafePublishable = Boolean(
    rawPublishable &&
    !rawPublishable.startsWith("sb_secret_") &&
    !rawPublishable.toLowerCase().includes("service_role"),
  );
  const hasSecret = Boolean(
    process.env["SUPABASE_SECRET_KEY"] || process.env["SUPABASE_SERVICE_ROLE_KEY"],
  );
  const hasJwks = Boolean(process.env["SUPABASE_JWKS_URL"]);
  let projectHost = "";
  let supabaseUrl = "";
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        projectHost = parsed.host;
        supabaseUrl = parsed.origin;
      }
    } catch {
      projectHost = "";
      supabaseUrl = "";
    }
  }
  const configured = Boolean(projectHost && isSafePublishable);
  return new Response(
    JSON.stringify({
      configured,
      projectHost,
      supabaseUrl: configured ? supabaseUrl : "",
      publishableKey: configured ? rawPublishable : "",
      hasPublishable: isSafePublishable,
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
