// consoleClient.js -- the only code that talks to the Console, and the only
// code that sees the API key.
//
// Rules (same as consoleAtlas.js): the key goes to the one configured address,
// never along a redirect; errors name the route and status, never headers or
// bodies.

export class ConsoleError extends Error {
  constructor(message, { status = 0, route = "", reason = "" } = {}) {
    super(message);
    this.name = "ConsoleError";
    this.status = status;
    this.route = route;
    if (reason) this.reason = reason; // "too large" (more bytes than the cap) or "unusable" (not JSON): the status of a feed list says which
  }
}

export function createConsoleClient({ baseUrl, apiKey, fetchImpl = globalThis.fetch, timeoutMs = 15_000 }) {
  const root = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const headers = (accept) => ({ accept, authorization: `Bearer ${apiKey}` });

  function target(path, query) {
    const url = new URL(path.replace(/^\//, ""), root);
    if (url.origin !== new URL(root).origin) throw new ConsoleError("Refused to leave the Console origin.", { route: path });
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    return url;
  }

  return {
    // extraHeaders: for values that must not sit in the URL (URLs reach logs); the key header cannot be overridden.
    async getJson(path, query, extraHeaders) {
      let response;
      try {
        response = await fetchImpl(target(path, query), {
          method: "GET",
          headers: { ...(extraHeaders || {}), ...headers("application/json") },
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch (error) {
        throw new ConsoleError(`Console ${path} failed (${error?.name === "TimeoutError" ? "timeout" : "network"}).`, { route: path });
      }
      if (!response.ok) {
        await response.body?.cancel?.().catch(() => {});
        throw new ConsoleError(`Console ${path} returned HTTP ${response.status}.`, { status: response.status, route: path });
      }
      try {
        return await response.json();
      } catch {
        throw new ConsoleError(`Console ${path} sent invalid JSON.`, { route: path });
      }
    },

    // A GET that honours ETag: sends If-None-Match when `etag` is given. Resolves { notModified: true } on a 304, else
    // { body, etag }. The body is read with a hard size cap (`maxBytes`), so an answer that never ends cannot fill memory.
    async getJsonConditional(path, query, { etag = "", maxBytes = 16_000_000 } = {}) {
      let response;
      try {
        response = await fetchImpl(target(path, query), {
          method: "GET",
          headers: { ...(etag ? { "if-none-match": etag } : {}), ...headers("application/json") },
          redirect: "error",
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch (error) {
        const reason = error?.name === "TimeoutError" ? "timeout" : "network"; // no answer at all (status 0): the log and the status say which (#343)
        throw new ConsoleError(`Console ${path} failed (${reason}).`, { route: path, reason });
      }
      if (response.status === 304) {
        await response.body?.cancel?.().catch(() => {});
        return { notModified: true };
      }
      if (!response.ok) {
        await response.body?.cancel?.().catch(() => {});
        throw new ConsoleError(`Console ${path} returned HTTP ${response.status}.`, { status: response.status, route: path });
      }
      try {
        const declared = Number(response.headers.get("content-length"));
        if (Number.isFinite(declared) && declared > maxBytes) throw new Error("too large");
        const chunks = [];
        let size = 0;
        for await (const chunk of response.body) {
          size += chunk.length;
          if (size > maxBytes) throw new Error("too large");
          chunks.push(chunk);
        }
        return { body: JSON.parse(Buffer.concat(chunks).toString("utf8")), etag: response.headers.get("etag") || "" };
      } catch (error) {
        await response.body?.cancel?.().catch(() => {});
        throw new ConsoleError(`Console ${path} sent an invalid or oversized answer.`, { route: path, reason: error?.message === "too large" ? "too large" : "unusable" });
      }
    },

    // Resolves with a Response whose body is the open event stream.
    async openStream(path, { signal, query } = {}) {
      let response;
      try {
        response = await fetchImpl(target(path, query), { method: "GET", headers: headers("text/event-stream"), redirect: "error", signal });
      } catch (error) {
        if (error?.name === "AbortError") throw error;
        throw new ConsoleError(`Console ${path} failed (network).`, { route: path });
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel?.().catch(() => {});
        throw new ConsoleError(`Console ${path} returned HTTP ${response.status}.`, { status: response.status, route: path });
      }
      return response;
    }
  };
}
