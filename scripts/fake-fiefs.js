// fake-fiefs.js -- an invented folder of members' sub-fiefs (#449) for the tests and the browser checks: no real person, place or picture.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// a 320 x 180 drawing made for this file
export const FAKE_PICTURE = Buffer.from("UklGRgYDAABXRUJQVlA4IPoCAADwIQCdASpAAbQAPrVapk8nJaQiI5iYeOAWiWdu4XJgr9zh/59SRD4jnGf/7q/qSzOc/AjFdebf3X91/df3X6qPOXfmrvzV35q781d+auS213YPxTmmq91sZj3B2CVelKuyNRk8rhgQShKO5/cPZN6+QuX6tByqYpMzUcju/8C0AkbQHKN14kFaHoLE/y15SgJEPP3EfiTtfPT9b9QiRyPVukxq1H94k7o/7cFqMymH6upkqTTzgzlYDKXVy9BNqKRMqPhh+au+tY9yG2tJIa/PT1/c+9gCEE/NX6mt3rRifqqmKm9Uxrkx0Yk84zh9O8GJ5t/dgZXuv7r+6/Vz38KetwpgyEv86hPxrc7gZJuKi1EPZhHsQTNgAP77ZUnzG9A/ANS7HeMPRRn+Czw7UAAACJWqVcAAAAAAy7yyDZH2KA8Jkkl4WaqD68+pCOluBJj4Mq2qQegs3dik7SckS00MARK1TRhqKUnq64NI0vWS+kobLWUXvkr7hCSHRsmjbnL/oUX8ddhRTyU1AHADHLz9u9M6rJz8Kg7hL3dklNEzM1aTwoVvib2p4bR5rdWO0jrTw4MzB/JXxBxf0GgPQY5rdWO0j1toA9X6sF5eqBNhkyGtDbRw3AT4ajov7r0Z0Exs7eGxN7Br72sPJdbVetRZaqSmKyJfhNIpoNY5FTJX5wSxPJEM92bklf+GI+7cgSFeF7+c+i3RCb7CI9g+4Iwt+Ba3SYCjHgATWCys1zL0k1E1QHgN0TSGxByJ3N16b8GKgENzVOXGnUGloYTSnpKf/xu4rUXaA+gFSgW7lU80Ekvog/Mq52ja/PeDa/IH2mWAXiMQAYjlwA+U3exCo9ldEbTGhFXt0m/aa7T/IGbxLQNUOvh1fmBVhSDsvBhwdhz+dX2grgcvGC8edH09UJLr5QVFotQbSroXCAg2fABt+2DsY3CeOOrF8SZ2ZBimwZnXIB6wIordRZkGXUV8hDUeKbwU7ByIzHOEAG3KV5yBrxQsdEAAAAAAAAA=", "base64");
export const FAKE_PICTURE_NAME = `${"0123456789abcdef".repeat(2)}.webp`;

export const fakeFiefs = (over = {}) => ({
  v: 1, map: "HaggaBasin",
  fiefs: [
    { id: "1", name: "Sandstone Hold", member: "example-one", x: -95000, y: -70000, picture: FAKE_PICTURE_NAME },
    { id: "2", name: "<b>Windtrap</b> & Sons", member: "example-two", x: 150000, y: 120000 }
  ],
  ...over
});

// The folder as the service reads it: fiefs.json and pictures/.
export function writeFakeFiefs(dir, list = fakeFiefs()) {
  mkdirSync(join(dir, "pictures"), { recursive: true });
  writeFileSync(join(dir, "pictures", FAKE_PICTURE_NAME), FAKE_PICTURE);
  writeFileSync(join(dir, "fiefs.json"), JSON.stringify(list));
  return dir;
}
