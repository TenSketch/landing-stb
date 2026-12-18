import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const app = read('public/admin/app.js');
const client = read('public/src/main.js');
const service = read('lib/vehicles.js');
const server = read('server.js');

function check(name, valid) {
  assert.ok(valid, name);
  console.log('OK:', name);
}

check('Admin create and edit each use one vehicles API call',
  /await api\('\/vehicles', \{ method: 'POST', body: JSON\.stringify\(body\) \}\)/.test(app) &&
  /await api\(`\/vehicles\/\$\{v.id\}`, \{ method: 'PUT', body: JSON\.stringify\(body\) \}\)/.test(app) &&
  !/await api\(`\/vehicles\/\$\{vehicle.id\}\/extended`/.test(app) &&
  !/await api\(`\/vehicles\/\$\{v.id\}\/extended`/.test(app));

check('Vehicle service accepts pricing and features in one database write',
  /base_fare_sgd: 'base_fare_sgd'/.test(service) &&
  /features_json: 'features_json'/.test(service) &&
  /export async function createVehicleType/.test(service) &&
  /INSERT INTO vehicle_types/.test(service));

check('Public fleet comes only from active admin API data',
  /WHERE is_active = TRUE/.test(server) &&
  /const source = getVehicles\(\)/.test(client) &&
  /Array\.isArray\(window\.__DB_VEHICLES\) \? window\.__DB_VEHICLES : \[\]/.test(client));

check('Customer model preference reaches booking submit and review',
  /function getPreferredVehicle\(\)/.test(client) &&
  /selectPreferredVehicle\(vid\)/.test(client) &&
  /submitVehicle = preferredVehicle\?\.fullName/.test(client) &&
  /if \(preferredVehicle\) submitFare = 'Pending Dispatch Quote'/.test(client));
