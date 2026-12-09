export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
}
