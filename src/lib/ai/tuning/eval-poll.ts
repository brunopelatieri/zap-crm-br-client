// Polling of the "Ajuste" evaluation panel while a run is in progress
// (SPEC 092 D-16).
//
// Every tick asks for the two selected runs and for the list of runs — three
// requests, all in the `ai-eval-runs` bucket (`RATE_LIMITS.adminAction`, 30
// per minute per user). At 12 s that is 15 per minute: half of the bucket,
// the other half stays for the admin's own clicks. At the old 3 s it was 60
// per minute and the panel ran into 429 by itself.

/** Interval between two ticks of the panel. */
export const EVAL_POLL_MS = 12_000;

/** Requests to `ai-eval-runs` routes per tick: 2 run details + the list. */
export const EVAL_POLL_REQUESTS_PER_TICK = 3;
