/** Defensive JSON POST helper shared by the AI side panels (explain / quiz /
 *  complexity). A naive `res.json()` throws the cryptic
 *  "Unexpected token '<' … is not valid JSON" when a proxy or the gateway in
 *  front of the app answers with an HTML error page (timeouts, 5xx); parsing
 *  the text ourselves lets every caller surface one clear, actionable
 *  message instead. */
export async function postJsonSafe<T = Record<string, unknown>>(
  url: string,
  payload: unknown,
  signal?: AbortSignal,
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  const text = await res.text();
  let data: T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    throw new Error(
      res.status >= 500 || res.status === 0
        ? "The AI service hit an error and returned an error page instead of an answer. Please retry in a moment."
        : "The server response could not be read (an intermediate proxy returned an error page). Please retry.",
    );
  }
  return { ok: res.ok, status: res.status, data };
}
