// startConfig.js -- the config refused at the start is asked for again (#471): a request limit, or a service that is away for a moment. Pure: no DOM.

// The pauses before the next try, in ms. Together they are longer than the server's one-minute request window. After the last the page stops.
export const START_DELAYS = Object.freeze([2000, 5000, 10000, 20000, 40000]);

// A refusal that may pass: a request that failed or timed out (store.js marks it), a request limit, or a server that is failing. Anything else, a
// broken answer or a fault of our own among them, would come out the same way again.
const mayPass = (e) => e?.unanswered === true || e?.status === 408 || e?.status === 429 || e?.status >= 500;

// `load` is tried until it answers. Each pause is up to half as long again, by chance, so pages refused together do not come back together.
export async function askAgain(load, { onWait = () => {}, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), random = Math.random } = {}) {
  for (let i = 0; ; i += 1) {
    try { return await load(); } catch (e) {
      if (i >= START_DELAYS.length || !mayPass(e)) throw e;
      onWait();
      await wait(START_DELAYS[i] * (1 + random() / 2));
    }
  }
}
