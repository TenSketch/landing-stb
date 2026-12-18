import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const server = read('lib/handlers.js');
const client = read('public/src/main.js');
const markup = read('public/index.html');

assert.match(server, /routes\.polyline\.encodedPolyline/);
assert.match(server, /estimationResult\.encodedPolyline = encodedPolyline/);
assert.match(client, /libraries=places,geometry/);
assert.match(client, /google\.maps\.geometry\.encoding\.decodePath/);
assert.doesNotMatch(client, /path: \[state\.pickupCoords, state\.destCoords\]/);
assert.match(client, /estimateId !== fareEstimateSerial/);
assert.match(markup, /id="route-preview-note"/);
assert.doesNotMatch(markup, /id="booking-timer-strip"/);
console.log('Road route preview regression tests passed');
