// Shared handlers used by both Vercel /api/* functions AND local Express server.js
import nodemailer from "nodemailer";
import { randomBytes } from "crypto";
import {
  guestEmail, adminEmail, reminderEmail,
  guestText, adminText, reminderText,
} from "../emails/templates.js";
import { saveBooking, getBooking, updateBooking, listAllBookings } from "./store.js";
import { estimateFaresForAllVehicles, calculateFareDetailed } from "./pricing.js";
import { getServerMapsApiKey } from "./googleMapsConfig.js";
import { persistBookingIdempotently, updateIdempotencyResponse, validateIdempotencyKey } from "./bookingIdempotency.js";
import { validateBookingInquiry } from "./bookingValidation.js";

function generateSecureVoucher() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  let code = "STB-";
  for (let i = 0; i < bytes.length; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

// ---------- SMTP transporter (singleton) ----------
let _transporter = null;
export function getTransporter() {
  if (_transporter !== null) return _transporter;
  const ok = Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD
  );
  if (!ok) {
    _transporter = false;
    return null;
  }
  _transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT || 587) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
  });
  return _transporter;
}

// ---------- Brand config from env ----------
export function makeBrand(baseUrl) {
  return {
    name: process.env.BRAND_NAME || "STB Singapore",
    tagline: process.env.BRAND_TAGLINE || "Majestic Hospitality Since 2014",
    logoUrl: process.env.LOGO_URL || "",
    phone: process.env.CONTACT_PHONE || "+65 9062 9107",
    email: process.env.CONTACT_EMAIL || "bala@tensketch.com",
    whatsapp: process.env.NEXT_PUBLIC_ADMIN_WHATSAPP_NUMBER || "+6590629107",
    site: process.env.SITE_URL || baseUrl || "https://singaporetourbooking.com",
    assignUrl: baseUrl ? `${baseUrl}/assign` : "",
  };
}
// ============================================
// FARE ESTIMATION (Database & Google Routes Driven)
// ============================================
export async function handleEstimateFare(payload, referer) {
  const { origin, destination, bookingType = "One Way", dateTime, hours, days } = payload || {};
  const normMode = bookingType.toLowerCase().includes("hour") ? "HOURLY" : 
                   bookingType.toLowerCase().includes("day") || bookingType.toLowerCase().includes("tour") ? "DAILY" : "ONE_WAY";

  let distanceKm = 0;
  let durationSeconds = 0;
  let usedFallback = false;
  let encodedPolyline = null;
  let originPlaceId = origin?.placeId || null;
  let destPlaceId = destination?.placeId || null;

  if (normMode === "ONE_WAY") {
    if (!origin || !destination) {
      return {
        status: 400,
        body: { error: "Both pickup (origin) and destination are required for one-way fare estimation." }
      };
    }

    const originLoc = getWaypointLocation(origin);
    const destLoc = getWaypointLocation(destination);

    if (!originLoc || !destLoc) {
      return {
        status: 400,
        body: { error: "Invalid origin or destination location format. Must contain placeId or latitude/longitude." }
      };
    }

    const apiKey = getServerMapsApiKey();
    if (!apiKey) {
      // Graceful no-key fallback: approximate distance from coordinates so fare quoting
      // keeps working without a server-side Google Maps key. Same admin pricing engine downstream;
      // the response is marked distanceSource:'approx'. (placeId-only inputs cannot be
      // resolved without Google, so those get a clear 400 instead of a 500.)
      const o = originLoc?.location?.latLng;
      const d = destLoc?.location?.latLng;
      if (!o || !d) {
        return {
          status: 400,
          body: { error: "Pickup and destination coordinates are required for fare estimation without Google Maps." }
        };
      }
      const rad = (x) => (x * Math.PI) / 180;
      const dLat = rad(d.latitude - o.latitude);
      const dLng = rad(d.longitude - o.longitude);
      const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(o.latitude)) * Math.cos(rad(d.latitude)) * Math.sin(dLng / 2) ** 2;
      const straightKm = 2 * 6371 * Math.asin(Math.sqrt(s));
      distanceKm = Math.max(1, straightKm * 1.3); // road-network factor
      durationSeconds = Math.round((distanceKm / 40) * 3600); // ~40 km/h city average
      usedFallback = true;
      console.log("[FARE ESTIMATION] Google Maps server key missing — using approximate coordinate distance");
    }

    if (!usedFallback) {
    try {
      const url = "https://routes.googleapis.com/directions/v2:computeRoutes";
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline",
          "Referer": referer || "https://singaporetourbooking.com/"
        },
        body: JSON.stringify({
          origin: originLoc,
          destination: destLoc,
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_UNAWARE",
          units: "METRIC"
        })
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error?.message || `Routes API returned status ${res.status}`);
      }

      const data = await res.json();
      if (!data.routes || data.routes.length === 0) {
        throw new Error("No driving route found between these locations.");
      }

      const distanceMeters = data.routes[0].distanceMeters;
      if (distanceMeters === undefined) {
        throw new Error("Distance details missing in route response.");
      }

      const durationStr = data.routes[0].duration || "";
      durationSeconds = parseInt(durationStr.replace("s", ""), 10) || 0;
      distanceKm = distanceMeters / 1000;
      encodedPolyline = data.routes[0].polyline?.encodedPolyline || null;
    } catch (err) {
      console.error("[FARE ESTIMATION] Error calling Google Routes API:", err.message);
      return {
        status: 500,
        body: {
          success: false,
          error: err.message || "Failed to calculate routes distance."
        }
      };
    }
    }
  }

  try {
    const estimationResult = await estimateFaresForAllVehicles({
      bookingType,
      distanceKm,
      durationSeconds,
      originPlaceId,
      destPlaceId,
      hours,
      days,
      dateTime
    });

    if (encodedPolyline && estimationResult && typeof estimationResult === "object") {
      estimationResult.encodedPolyline = encodedPolyline;
      estimationResult.distanceSource = 'google_routes';
    }
    if (usedFallback && estimationResult && typeof estimationResult === "object") {
      estimationResult.distanceSource = "approx";
    }

    return {
      status: 200,
      body: estimationResult
    };
  } catch (err) {
    console.error("[FARE ESTIMATION] Pricing calculation failed:", err.message);
    return {
      status: 500,
      body: {
        success: false,
        error: err.message || "Pricing configuration error."
      }
    };
  }
}

function getWaypointLocation(item) {
  if (!item) return null;
  if (item.placeId) {
    return { placeId: item.placeId };
  }
  const lat = item.lat ?? item.latitude;
  const lng = item.lng ?? item.longitude;
  if (lat !== undefined && lng !== undefined) {
    return {
      location: {
        latLng: {
          latitude: Number(lat),
          longitude: Number(lng)
        }
      }
    };
  }
  return null;
}

// ============================================
// CREATE BOOKING (Authoritative Server-Side Fare Authority)
// ============================================
export async function handleCreateBooking(payload, baseUrl, rawIdempotencyKey = null) {
  const keyValidation = validateIdempotencyKey(rawIdempotencyKey);
  if (!keyValidation.valid) {
    return { status: 400, body: { success: false, error: "Invalid Idempotency-Key. Use 8–200 letters, numbers, dots, underscores, colons or hyphens." } };
  }
  const idempotencyKey = keyValidation.key;
  const bookingValidation = validateBookingInquiry(payload);
  if (!bookingValidation.valid) {
    return { status: 400, body: { success: false, error: bookingValidation.error } };
  }
  const {
    passengerName, passengerEmail, passengerPhone,
    vehicle, pickup, destination, dateTime, flightNo,
    currency, paymentMethod, pax,
    bookingType, notes,
    pickupPlaceId, pickupCoords, destPlaceId, destCoords,
    distanceKm, hours, days,
  } = payload || {};

  // Authoritative server-side fare calculation (ignore client-supplied amounts)
  const vehicleToUse = vehicle || "4-Seater";
  let calculatedFare = "Pending Verification on Dispatch";
  let authoritativeAmount = null;

  try {
    const fareCalc = await calculateFareDetailed({
      vehicleName: vehicleToUse,
      bookingType: bookingType || "One Way",
      distanceKm: distanceKm ? Number(distanceKm) : 0,
      originPlaceId: pickupPlaceId || null,
      destPlaceId: destPlaceId || null,
      hours: hours ? Number(hours) : 1,
      days: days ? Number(days) : 1,
      dateTime
    });
    if (fareCalc && fareCalc.totalFare) {
      authoritativeAmount = fareCalc.totalFare;
      calculatedFare = `Estimated SGD ${fareCalc.totalFare.toFixed(2)}`;
    }
  } catch (err) {
    console.warn("[BOOKING] Authoritative fare calculation failed, falling back to manual dispatch verification:", err.message);
  }

  const generatedVoucher = generateSecureVoucher();

  const booking = {
    id: generatedVoucher,
    voucherCode: generatedVoucher,
    passengerName, passengerEmail, passengerPhone,
    vehicle: vehicle || "Standard Private Transport",
    pickup, destination, dateTime, flightNo,
    fare: calculatedFare,
    currency: currency || "SGD",
    paymentMethod: paymentMethod || "Pay After Service",
    pax: pax || "1-3 Passengers",
    bookingType: bookingType || "One Way",
    notes: notes || null,
    pickupPlaceId: pickupPlaceId || null,
    pickupCoords: pickupCoords || null,
    destPlaceId: destPlaceId || null,
    destCoords: destCoords || null,
    distanceKm: distanceKm ? Number(distanceKm) : null,
    driverName: null, driverPhone: null, driverPlate: null, driverPhotoUrl: null,
    reminderSentAt: null,
    createdAt: new Date().toISOString(),
  };

  const adminWa = (process.env.NEXT_PUBLIC_ADMIN_WHATSAPP_NUMBER || "+6590629107").replace(/[^0-9]/g, "");
  let waText = `*STB Singapore — Transport Booking Inquiry*\n\n`;
  waText += `🎟 *Inquiry Ref:* ${booking.voucherCode}\n`;
  waText += `👤 *Passenger:* ${passengerName}\n`;
  waText += `📱 *WhatsApp:* ${passengerPhone}\n`;
  waText += `✉️ *Email:* ${passengerEmail}\n`;
  waText += `🚘 *Vehicle Choice:* ${booking.vehicle}\n`;
  waText += `🚘 *Booking Type:* ${booking.bookingType}\n`;
  waText += `📍 *Pickup:* ${pickup}\n`;
  if (destination) waText += `🏁 *Destination:* ${destination}\n`;
  waText += `📅 *Date & Time:* ${dateTime || "Flexible"}\n`;
  waText += `👥 *Passengers:* ${pax || "1-3 Passengers"}\n`;
  if (flightNo) waText += `✈️ *Flight:* ${flightNo}\n`;
  if (notes) waText += `📝 *Notes:* ${notes}\n`;
  waText += `💰 *Fare:* ${booking.fare}\n`;
  waText += `💰 *Payment:* No prepayment required (Pay after trip)\n\n`;
  waText += `Please confirm vehicle availability for this inquiry. Thank you!`;
  const whatsappUrl = `https://wa.me/${adminWa}?text=${encodeURIComponent(waText)}`;

  const initialBody = { success: true, message: "Transport inquiry received.", booking, emailsSent: { customer: null, admin: null }, whatsappUrl };
  let persistence;
  try {
    persistence = await persistBookingIdempotently({
      key: idempotencyKey,
      payload: payload || {},
      booking,
      responseBody: initialBody
    });
  } catch (err) {
    console.error("[BOOKING] Persistence failed:", err.message);
    return { status: 500, body: { success: false, error: "We could not save your booking request. Please retry using the same Idempotency-Key." } };
  }
  if (persistence.kind !== "created") {
    return { status: persistence.status, body: persistence.body };
  }

  const emailResult = { customer: null, admin: null };
  const transporter = getTransporter();
  if (transporter) {
    const brand = makeBrand(baseUrl);
    const adminBrand = { ...brand, assignUrl: `${baseUrl}/assign/${encodeURIComponent(booking.voucherCode)}` };
    const fromAddress = process.env.EMAIL_FROM || process.env.SMTP_USER;
    const fromHeader = `"${brand.name}" <${fromAddress}>`;

    try {
      const info = await transporter.sendMail({
        from: fromHeader, replyTo: brand.email, to: passengerEmail,
        subject: `STB Transport Inquiry Received — ${booking.voucherCode}`,
        html: guestEmail(booking, brand), text: guestText(booking),
      });
      emailResult.customer = { ok: true, id: info.messageId };
    } catch (err) {
      emailResult.customer = { ok: false, error: err.message };
      console.error("[EMAIL] Guest inquiry failed:", err.message);
    }

    try {
      const adminTo = process.env.ADMIN_NOTIFICATION_EMAIL || process.env.SMTP_USER;
      const info = await transporter.sendMail({
        from: fromHeader, replyTo: passengerEmail, to: adminTo,
        subject: `New STB Transport Inquiry — ${booking.voucherCode}`,
        html: adminEmail(booking, adminBrand), text: adminText(booking),
      });
      emailResult.admin = { ok: true, id: info.messageId };
    } catch (err) {
      emailResult.admin = { ok: false, error: err.message };
      console.error("[EMAIL] Admin alert failed:", err.message);
    }
  }

  const responseBody = { success: true, message: "Transport inquiry received.", booking, emailsSent: emailResult, whatsappUrl };
  try {
    await updateIdempotencyResponse(idempotencyKey, responseBody);
  } catch (err) {
    console.error("[BOOKING] Failed to update idempotency response:", err.message);
  }
  return { status: 200, body: responseBody };
}

// ============================================
// ASSIGN DRIVER
// ============================================
export async function handleGetAssign(voucherCode) {
  const booking = await getBooking(voucherCode);
  return {
    status: booking ? 200 : 404,
    html: renderAssignPage({ booking, ok: Boolean(booking?.driverName) }),
  };
}

export async function handlePostAssign(voucherCode, body, baseUrl) {
  const { driverName, driverPhone, driverPlate, driverPhotoUrl } = body || {};
  const updated = await updateBooking(voucherCode, {
    driverName: (driverName || "").trim() || null,
    driverPhone: (driverPhone || "").trim() || null,
    driverPlate: (driverPlate || "").trim().toUpperCase() || null,
    driverPhotoUrl: (driverPhotoUrl || "").trim() || null,
    driverAssignedAt: new Date().toISOString(),
  });

  let message = "";
  if (updated) {
    // Fire the "chauffeur assigned" email to the guest right now (no cron needed).
    const transporter = getTransporter();
    if (transporter && updated.passengerEmail && updated.driverName && updated.driverPlate) {
      try {
        const brand = makeBrand(baseUrl);
        const fromAddress = process.env.EMAIL_FROM || process.env.SMTP_USER;
        const info = await transporter.sendMail({
          from: `"${brand.name}" <${fromAddress}>`,
          replyTo: brand.email,
          to: updated.passengerEmail,
          subject: `✓ Your chauffeur is assigned — ${updated.voucherCode}`,
          html: reminderEmail(updated, brand),
          text: reminderText(updated),
        });
        await updateBooking(voucherCode, {
          reminderSentAt: new Date().toISOString(),
          reminderMessageId: info.messageId,
        });
        message = `✓ Saved. Chauffeur details emailed to ${updated.passengerEmail}.`;
        console.log("[NOTIFY] Chauffeur email sent for", voucherCode, "→", updated.passengerEmail);
      } catch (err) {
        message = `✓ Saved, but email to guest failed: ${err.message}`;
        console.error("[NOTIFY] Email failed for", voucherCode, err.message);
      }
    } else {
      message = "✓ Saved.";
    }
  }
  return {
    status: updated ? 200 : 404,
    html: renderAssignPage({ booking: updated, message, ok: true }),
  };
}

function renderAssignPage({ booking, message = "", ok = false }) {
  const brand = {
    name: process.env.BRAND_NAME || "STB Singapore",
    logoUrl: process.env.LOGO_URL || "",
  };

  if (!booking) {
    return `<!doctype html><html><head><meta charset="utf-8"><title>Not Found</title>
    <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400..600&family=Manrope:wght@500;700;800&display=swap" rel="stylesheet">
    <style>body{font-family:'Manrope',sans-serif;background:#FBF7F0;margin:0;padding:60px 20px;display:flex;justify-content:center;color:#141414;}
    .box{max-width:440px;background:#fff;padding:40px;border-radius:20px;box-shadow:0 8px 24px rgba(0,0,0,0.06);text-align:center;}
    h1{font-family:'Fraunces',serif;font-weight:500;letter-spacing:-0.02em;color:#E31E24;}</style></head>
    <body><div class="box"><h1>Booking not found</h1><p style="color:#6B6B6B;">The voucher code doesn't match any reservation.</p></div></body></html>`;
  }

  const val = (k, def = "") => (booking[k] ?? def);
  const e = (str) => String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/`/g, '&#96;');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Assign Driver — ${e(booking.voucherCode)}</title>
  <link rel="icon" href="/stb-logo.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400..600&family=Manrope:wght@500;700;800&display=swap" rel="stylesheet">
  <style>
    *{box-sizing:border-box;} body{margin:0;font-family:'Manrope',sans-serif;background:#FBF7F0;color:#141414;padding:32px 16px;min-height:100vh;}
    .container{max-width:560px;margin:0 auto;background:#fff;border-radius:24px;box-shadow:0 8px 24px rgba(0,0,0,0.06);overflow:hidden;}
    .ribbon{height:4px;background:linear-gradient(90deg,#E31E24,#D4A24A,#E31E24);}
    .header{padding:28px 32px 8px;text-align:center;}
    .header img{height:56px;margin-bottom:8px;}
    .brand{font-family:'Fraunces',serif;font-size:18px;font-weight:500;color:#141414;letter-spacing:-0.01em;}
    .badge{display:inline-block;background:#FDECEC;color:#B8171C;font-size:11px;font-weight:800;letter-spacing:0.15em;text-transform:uppercase;padding:6px 14px;border-radius:999px;margin:12px 0 8px;}
    h1{font-family:'Fraunces',serif;font-weight:500;font-size:26px;letter-spacing:-0.02em;margin:8px 0 4px;text-align:center;}
    h1 em{font-style:italic;color:#E31E24;}
    .sub{text-align:center;color:#6B6B6B;font-size:13px;margin-bottom:24px;}
    .booking-strip{margin:0 32px 24px;padding:16px;background:#FBF7F0;border-radius:14px;font-size:12px;line-height:1.7;color:#141414;}
    .booking-strip strong{color:#E31E24;}
    form{padding:0 32px 32px;}
    label{display:block;font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#6B6B6B;margin:14px 0 6px;}
    input[type=text],input[type=tel],input[type=url]{width:100%;padding:12px 16px;border:1.5px solid #E8E4DE;border-radius:12px;font-size:14px;font-weight:600;font-family:inherit;outline:none;background:#fff;color:#141414;transition:all .2s ease;}
    input:focus{border-color:#E31E24;box-shadow:0 0 0 4px rgba(227,30,36,0.08);}
    .row{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
    @media(max-width:480px){.row{grid-template-columns:1fr;}}
    button{width:100%;margin-top:22px;padding:16px;background:linear-gradient(135deg,#E31E24,#B8171C);color:#fff;font-family:inherit;font-size:14px;font-weight:800;letter-spacing:0.02em;border:none;border-radius:14px;cursor:pointer;box-shadow:0 6px 20px rgba(227,30,36,0.3);transition:all .2s ease;}
    button:hover{transform:translateY(-1px);box-shadow:0 10px 28px rgba(227,30,36,0.4);}
    .note{margin-top:12px;font-size:11px;text-align:center;color:#6B6B6B;line-height:1.5;}
    .ok{background:#E8F5E9;color:#1B7B3F;padding:14px 16px;border-radius:12px;font-size:13px;font-weight:700;margin:0 32px 20px;text-align:center;}
  </style></head><body>
  <div class="container">
    <div class="ribbon"></div>
    <div class="header">
      ${brand.logoUrl ? `<img src="${e(brand.logoUrl)}" alt="${e(brand.name)}"/>` : ""}
      <div class="brand">${e(brand.name)} · Dispatch</div>
      <div class="badge">Assign Driver</div>
      <h1>Booking <em>${e(booking.voucherCode)}</em></h1>
      <p class="sub">Fill in chauffeur details — the guest is emailed instantly the moment you save.</p>
    </div>
    ${message ? `<div class="ok">${e(message)}</div>` : ""}
    <div class="booking-strip">
      <div><strong>${e(val("passengerName"))}</strong>${val("pax","") ? " · " + e(val("pax")) : ""}</div>
      <div>${e(val("pickup"))}${val("destination") ? " → " + e(val("destination")) : ""}</div>
      <div>${e(val("dateTime","Flexible"))}${val("flightNo") ? " · Flight " + e(val("flightNo")) : ""}</div>
      <div>${e(val("vehicle"))} · ${e(val("fare"))} ${e(val("currency",""))}</div>
    </div>
    <form method="POST" action="/assign/${encodeURIComponent(booking.voucherCode)}">
      <label>Driver name</label>
      <input type="text" name="driverName" required value="${e(val("driverName",""))}" placeholder="e.g. Chandran Raj" />
      <div class="row">
        <div>
          <label>Driver phone</label>
          <input type="tel" name="driverPhone" value="${e(val("driverPhone",""))}" placeholder="+65 9123 4567" />
        </div>
        <div>
          <label>Vehicle plate</label>
          <input type="text" name="driverPlate" required value="${e(val("driverPlate",""))}" placeholder="SGX 1234 A" style="text-transform:uppercase;" />
        </div>
      </div>
      <label>Driver photo URL (optional)</label>
      <input type="url" name="driverPhotoUrl" value="${e(val("driverPhotoUrl",""))}" placeholder="https://..." />
      <button type="submit">${ok ? "Update Driver Details" : "Save & Email Guest"}</button>
      <div class="note">You can edit these details anytime by re-opening this link.<br>Every save re-emails <strong>${e(val("passengerEmail"))}</strong> with the latest chauffeur info.</div>
    </form>
  </div></body></html>`;
}


