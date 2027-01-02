// A page of a site with a sub-fief register (#479, #482), for the browser checks: the page is marked, and a stand-in of the service in memory answers beside it
// (scripts/fake-register.js). Every member, character and base in it is invented.

import { createFakeRegister, routeOf } from "../scripts/fake-register.js";
import { FAKE_PICTURE } from "../scripts/fake-fiefs.js";
import { expect } from "./fixtures.js";

export const marked = (html, hint = "") => html.replace('<html lang="en"', `<html lang="en" data-fief-register="1"${hint ? ` data-fief-characters="${hint}"` : ""}`);

// In the page: `unread` is how many calls to the register it has not read the answer of.
function countUnread() {
  const own = window.fetch;
  window.unread = 0;
  window.fetch = async (...call) => {
    if (!String(call[0]).includes("/api/fief-register/")) return own(...call);
    let done = false; // once for an answer, however many of its ways the page tries
    const read = () => { if (done) return; done = true; const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); window.unread--; }; port2.postMessage(0); }; // after all that the answer sets off at once
    window.unread++;
    let answer;
    try { answer = await own(...call); } catch (error) { read(); throw error; }
    // the page reads with text() or blob(); the other ways are counted too, so a new one does not leave the count up (#522)
    for (const how of ["text", "blob", "json", "arrayBuffer", "formData", "bytes"]) { const as = answer[how]?.bind(answer); if (as) answer[how] = () => as().finally(read); }
    return answer;
  };
}
export const answered = (page) => expect.poll(() => page.evaluate(() => window.unread), { message: "answers of the register the page has not read", timeout: 15_000 }).toBe(0); // longer than the 5 s default: a very slow machine (#522)
// The clock jumps only when every answer has been read, however slow the machine is (#519). The page gives up a call after twenty seconds of its own clock, so an answer
// that is on its way would never come; and a wait the service asks for begins when its answer is read.
export async function later(page, ms) {
  await answered(page);
  await page.clock.fastForward(ms);
}

// `calls`: the ones the service answers, if not all. The other options are the stand-in's own. `slow`: how long each answer takes, by route, in milliseconds.
// `hint`: the site's own words on where a character is registered.
export async function withRegister(page, { origin, calls = "**", slow = {}, hint, ...options }) {
  const service = createFakeRegister({ origin, ...options });
  await page.addInitScript(countUnread);
  await page.route(`${origin}/`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: marked(await response.text(), hint) });
  });
  await page.route(`**/api/fief-register/${calls}`, async (route) => {
    const request = route.request();
    const headers = await request.allHeaders();
    const path = new URL(request.url()).pathname;
    const upload = path.endsWith("/pictures");
    const body = request.postDataBuffer() ?? (upload ? FAKE_PICTURE : undefined); // a browser may not tell a check the bytes of a file it sends
    const wait = slow[routeOf(path)];
    if (wait) await new Promise((done) => { setTimeout(done, wait); });
    if (request.failure()) return; // given up by the page meanwhile: the service never had it
    const got = await service.exchange({ method: request.method(), path, headers: { ...headers, ...(upload ? { "content-length": String(body.length) } : {}) }, body });
    await (got ? route.fulfill(got) : route.abort()).catch(() => {}); // the page may have given the call up meanwhile
  });
  return service;
}
