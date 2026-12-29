// Only to measure the speed from Uganda (M0.10). This branch is never merged.
export const runtime = 'edge'; // Only this kind keeps to its region.
export const dynamic = 'force-dynamic';
export const preferredRegion = 'fra1';

export function GET(): Response {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}
