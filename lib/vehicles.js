// Vehicle management service
import { query } from './db.js';

export async function listVehicleTypes({ activeOnly = false } = {}) {
  let sql = `SELECT * FROM vehicle_types`;
  if (activeOnly) sql += ` WHERE is_active = TRUE`;
  sql += ` ORDER BY sort_order ASC, display_order ASC, id ASC`;
  const res = await query(sql);
  return res.rows;
}

export async function getVehicleTypeById(id) {
  const res = await query('SELECT * FROM vehicle_types WHERE id = $1', [id]);
  return res.rows[0] || null;
}

// The vehicle record is saved atomically, including all frontend/catalog fields.
// This avoids orphaned half-filled vehicles when the admin's second API call fails.
const VEHICLE_FIELDS = {
  name: 'name', description: 'description', paxMax: 'pax_max',
  luggageCapacity: 'luggage_capacity', imageUrl: 'image_url', sortOrder: 'sort_order',
  isActive: 'is_active', slug: 'slug', full_name: 'full_name',
  category: 'category', tag: 'tag', tag_style: 'tag_style',
  pax: 'pax', luggage: 'luggage', base_fare_sgd: 'base_fare_sgd',
  per_km_sgd: 'per_km_sgd', min_fare_sgd: 'min_fare_sgd',
  hourly_sgd: 'hourly_sgd', fallback_image_url: 'fallback_image_url',
  description_html: 'description_html', features_json: 'features_json',
  display_order: 'display_order'
};

function normalizeVehicleValue(key, value) {
  if (key === 'features_json') return JSON.stringify(Array.isArray(value) ? value : []);
  return value;
}

export async function createVehicleType(data = {}) {
  if (typeof data.name !== 'string' || !data.name.trim()) throw new Error('Vehicle name is required.');
  const name = data.name.trim();
  const slug = (data.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).slice(0, 120);
  const prepared = {
    name,
    description: data.description ?? null,
    paxMax: data.paxMax ?? data.pax ?? 4,
    luggageCapacity: data.luggageCapacity ?? data.luggage ?? 2,
    imageUrl: data.imageUrl ?? null,
    sortOrder: data.sortOrder ?? 0,
    isActive: true,
    slug,
    full_name: data.full_name ?? name,
    category: data.category ?? 'sedan',
    tag: data.tag ?? null,
    tag_style: data.tag_style ?? 'gold',
    pax: data.pax ?? data.paxMax ?? 4,
    luggage: data.luggage ?? data.luggageCapacity ?? 2,
    base_fare_sgd: data.base_fare_sgd ?? 0,
    per_km_sgd: data.per_km_sgd ?? 0,
    min_fare_sgd: data.min_fare_sgd ?? 0,
    hourly_sgd: data.hourly_sgd ?? 0,
    fallback_image_url: data.fallback_image_url ?? null,
    description_html: data.description_html ?? null,
    features_json: data.features_json ?? [],
    display_order: data.display_order ?? data.sortOrder ?? 0
  };
  const entries = Object.entries(prepared);
  const columns = entries.map(([key]) => VEHICLE_FIELDS[key]);
  const values = entries.map(([key, value]) => normalizeVehicleValue(key, value));
  const placeholders = values.map((_, i) => `$${i + 1}`);
  const result = await query(
    `INSERT INTO vehicle_types (${columns.join(', ')}, created_at, updated_at)
     VALUES (${placeholders.join(', ')}, NOW(), NOW()) RETURNING *`,
    values
  );
  return result.rows[0];
}

export async function updateVehicleType(id, data = {}) {
  const updates = [];
  const params = [];
  for (const [key, value] of Object.entries(data)) {
    const col = VEHICLE_FIELDS[key];
    if (!col || value === undefined) continue;
    params.push(normalizeVehicleValue(key, value));
    updates.push(`${col} = $${params.length}`);
  }
  if (updates.length === 0) return getVehicleTypeById(id);
  params.push(id);
  const result = await query(
    `UPDATE vehicle_types SET ${updates.join(', ')}, updated_at = NOW()
     WHERE id = $${params.length} RETURNING *`, params
  );
  return result.rows[0] || null;
}

export async function deleteVehicleType(id) {
  await query('UPDATE vehicle_types SET is_active = FALSE, updated_at = NOW() WHERE id = $1', [id]);
  return true;
}
