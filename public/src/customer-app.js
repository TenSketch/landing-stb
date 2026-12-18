// STB Singapore — Customer PWA + Auth + Dynamic Content
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const escapeHtml = (str) => String(str).replace(/\u0026/g, '&amp;').replace(/\u003c/g, '&lt;').replace(/\u003e/g, '&gt;').replace(/"/g, '&quot;');

  let customer = null;
  let appConfig = {};
  let accountMenuBound = false;

  async function api(path, options = {}) {
    const url = path.startsWith('/api') ? path : `/api${path}`;
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  async function loadConfig() {
    try {
      appConfig = await api('/config');
      applyDynamicContent();
    } catch (e) {
      console.warn('[CustomerApp] config load failed', e.message);
    }
  }

  function applyDynamicContent() {
    const brand = appConfig.brand || {};
    const content = appConfig.content || {};
    document.title = brand.name ? `${brand.name} — Private Transport` : document.title;
    $$('[data-dynamic="brand-name"]').forEach(el => el.textContent = brand.name || el.textContent);
    $$('[data-dynamic="brand-tagline"]').forEach(el => el.textContent = brand.tagline || el.textContent);
    $$('[data-dynamic="phone"]').forEach(el => { el.href = `tel:${(brand.phone || '').replace(/\s/g, '')}`; el.textContent = brand.phone || el.textContent; });
    $$('[data-dynamic="whatsapp"]').forEach(el => { el.href = `https://wa.me/${(brand.whatsapp || '').replace(/\D/g, '')}`; });
    $$('[data-dynamic="email"]').forEach(el => { el.href = `mailto:${brand.email}`; el.textContent = brand.email || el.textContent; });
    $$('[data-dynamic="tolls-text"]').forEach(el => el.textContent = content.tollsExcludedText || el.textContent);
    $$('[data-dynamic="fare-disclaimer"]').forEach(el => el.textContent = content.fareDisclaimer || el.textContent);
    $$('[data-dynamic="fare-text"]').forEach(el => el.textContent = content.estimatedFareText || el.textContent);
    $$('[data-dynamic="instructions"]').forEach(el => el.textContent = content.bookingInstructions || el.textContent);
    $$('[data-dynamic="cancellation"]').forEach(el => el.textContent = content.cancellationText || el.textContent);
  }

  async function loadSession() {
    try {
      const data = await api('/auth/session');
      customer = data.customer;
    } catch (e) {
      customer = null;
    }
    updateAccountUI();
  }

  function updateAccountUI() {
    const container = $('#account-menu');
    if (!container) return;
    if (customer) {
      container.innerHTML = `
        <button id="account-btn" class="stb-nav-link flex items-center gap-2" data-action="toggle-dropdown">
          <span class="material-symbols-outlined">account_circle</span>
          <span class="hidden sm:inline">${escapeHtml(customer.name)}</span>
        </button>
        <div id="account-dropdown" class="hidden absolute right-0 top-full mt-2 bg-white rounded-xl shadow-lg border border-[#E8E4DE] p-3 min-w-[180px] z-50">
          <a href="#" class="block px-3 py-2 text-sm font-semibold hover:bg-[#FBF7F0] rounded-lg" data-action="profile">My Profile</a>
          <a href="#" class="block px-3 py-2 text-sm font-semibold hover:bg-[#FBF7F0] rounded-lg" data-action="bookings">My Bookings</a>
          <a href="#" class="block px-3 py-2 text-sm font-semibold hover:bg-[#FBF7F0] rounded-lg text-red-600" data-action="logout">Logout</a>
        </div>`;
    } else {
      container.innerHTML = `
        <button id="account-btn" class="stb-nav-link flex items-center gap-2" data-action="open-auth">
          <span class="material-symbols-outlined">account_circle</span>
          <span class="hidden sm:inline">Account</span>
        </button>`;
    }
  }

  function bindAccountMenu() {
    if (accountMenuBound) return;
    const container = $('#account-menu');
    if (!container) return;
    container.addEventListener('click', async (e) => {
      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;
      e.preventDefault();
      e.stopPropagation();
      const action = actionEl.dataset.action;
      if (action === 'open-auth') return openAuthModal();
      if (action === 'toggle-dropdown') {
        const drop = $('#account-dropdown');
        drop?.classList.toggle('hidden');
        return;
      }
      $('#account-dropdown')?.classList.add('hidden');
      if (action === 'profile') openProfileModal();
      if (action === 'bookings') openBookingsModal();
      if (action === 'logout') { await api('/auth/logout', { method: 'POST' }); customer = null; updateAccountUI(); }
    });
    accountMenuBound = true;
  }

  window.openStbAuthModal = () => openAuthModal();

  function openAuthModal() {
    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 stb-auth-modal';
    modal.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 relative">
        <button class="absolute top-4 right-4 text-gray-500 hover:text-black" id="close-auth"><span class="material-symbols-outlined">close</span></button>
        <h2 class="font-display text-xl font-bold mb-1">STB Account</h2>
        <p class="text-sm text-gray-600 mb-5">Sign in to view your booking history, or continue as a guest.</p>
        <form id="auth-form" class="space-y-4">
          <div><label class="block text-xs font-bold uppercase text-gray-500 mb-1">Email</label><input type="email" id="auth-email" class="w-full border border-[#E8E4DE] rounded-xl px-4 py-3 font-semibold focus:border-[#E31E24] focus:outline-none" required></div>
          <div><label class="block text-xs font-bold uppercase text-gray-500 mb-1">Password</label><input type="password" id="auth-password" class="w-full border border-[#E8E4DE] rounded-xl px-4 py-3 font-semibold focus:border-[#E31E24] focus:outline-none" required></div>
          <button type="submit" class="w-full bg-[#E31E24] text-white font-bold py-3 rounded-xl shadow-lg hover:brightness-95">Sign In</button>
        </form>
        <div class="mt-4 text-center text-sm">
          <a href="#" class="text-[#E31E24] font-semibold" id="show-register">Create account</a> · <a href="#" class="text-gray-600" id="show-forgot">Forgot password?</a>
        </div>
        <form id="register-form" class="space-y-4 hidden">
          <div><label class="block text-xs font-bold uppercase text-gray-500 mb-1">Name</label><input type="text" id="reg-name" class="w-full border border-[#E8E4DE] rounded-xl px-4 py-3 font-semibold" required></div>
          <div><label class="block text-xs font-bold uppercase text-gray-500 mb-1">Email</label><input type="email" id="reg-email" class="w-full border border-[#E8E4DE] rounded-xl px-4 py-3 font-semibold" required></div>
          <div><label class="block text-xs font-bold uppercase text-gray-500 mb-1">Password</label><input type="password" id="reg-password" class="w-full border border-[#E8E4DE] rounded-xl px-4 py-3 font-semibold" required minlength="8"></div>
          <div><label class="block text-xs font-bold uppercase text-gray-500 mb-1">Phone</label><input type="tel" id="reg-phone" class="w-full border border-[#E8E4DE] rounded-xl px-4 py-3 font-semibold"></div>
          <button type="submit" class="w-full bg-[#E31E24] text-white font-bold py-3 rounded-xl shadow-lg hover:brightness-95">Create Account</button>
          <p class="text-center text-sm mt-2"><a href="#" class="text-gray-600" id="show-login">Already have an account? Sign in</a></p>
        </form>
      </div>`;
    document.body.appendChild(modal);
    $('#close-auth').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });

    $('#show-register').addEventListener('click', (e) => { e.preventDefault(); $('#auth-form').classList.add('hidden'); $('#register-form').classList.remove('hidden'); });
    $('#show-login').addEventListener('click', (e) => { e.preventDefault(); $('#register-form').classList.add('hidden'); $('#auth-form').classList.remove('hidden'); });
    $('#show-forgot').addEventListener('click', async (e) => {
      e.preventDefault();
      const email = $('#auth-email').value.trim();
      if (!email) return alert('Enter your email');
      try { await api('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }); alert('If an account exists, a reset link has been sent.'); } catch (err) { alert(err.message); }
    });

    $('#auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const data = await api('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: $('#auth-email').value.trim(), password: $('#auth-password').value })
        });
        customer = data.customer;
        modal.remove();
        updateAccountUI();
        openBookingsModal();
      } catch (err) { alert(err.message); }
    });

    $('#register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const data = await api('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            name: $('#reg-name').value.trim(),
            email: $('#reg-email').value.trim(),
            password: $('#reg-password').value,
            phone: $('#reg-phone').value.trim()
          })
        });
        customer = data.customer;
        modal.remove();
        updateAccountUI();
        alert('Account created. Please verify your email (dev mode: verification is automatic).');
      } catch (err) { alert(err.message); }
    });
  }

  async function openBookingsModal() {
    const previousFocus = document.activeElement;
    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-[70] bg-[#F8F6F2] overflow-y-auto stb-bookings-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'trip-dashboard-title');
    modal.innerHTML = `
      <div class="max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-12">
        <header class="flex items-center justify-between gap-4 mb-6">
          <div><p class="text-xs font-bold uppercase text-[#E31E24] mb-1">Singapore Tour Booking</p>
            <h2 id="trip-dashboard-title" class="font-display text-3xl font-bold text-[#242424]">My Trips</h2>
            <p class="text-sm text-gray-600">Track your advance booking requests and confirmed rides.</p></div>
          <button type="button" id="close-bookings" class="p-3 rounded-xl bg-white border" aria-label="Close my trips">
            <span class="material-symbols-outlined">close</span></button>
        </header>
        <div class="flex items-center justify-between gap-2 flex-wrap mb-5">
          <div class="flex gap-2" role="group" aria-label="Filter trips">
            <button type="button" data-trip-filter="all" class="trip-filter bg-[#E31E24] text-white rounded-xl px-4 py-2 text-sm font-bold" aria-pressed="true">All</button>
            <button type="button" data-trip-filter="upcoming" class="trip-filter bg-white rounded-xl px-4 py-2 text-sm font-bold" aria-pressed="false">Upcoming</button>
            <button type="button" data-trip-filter="past" class="trip-filter bg-white rounded-xl px-4 py-2 text-sm font-bold" aria-pressed="false">Past</button>
          </div>
          <button type="button" id="refresh-trips" class="text-sm font-bold underline">Refresh status</button>
        </div>
        <div id="trip-list" aria-live="polite">Loading your trips…</div>
        <div class="mt-8 flex gap-4 flex-wrap">
          <a href="/#booking-widget-container" id="book-another-trip" class="inline-flex bg-[#E31E24] text-white font-bold rounded-xl px-5 py-3">Plan another trip</a>
          <p class="text-sm text-gray-600 self-center">No advance payment. Our team confirms availability manually.</p>
        </div>
      </div>`;
    document.body.appendChild(modal);
    let bookings = [];
    let filter = 'all';
    const close = () => {
      modal.remove();
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    };
    const formatDate = value => {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? 'Date to be confirmed' :
        new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore',
          day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date) + ' SGT';
    };
    const isPast = b => ['COMPLETED','CANCELLED','NO_SHOW'].includes(b.status) ||
      (b.date_time && !Number.isNaN(new Date(b.date_time).getTime()) && new Date(b.date_time).getTime() < Date.now());
    const stepLabels = ['Requested', 'Confirmed', 'Driver assigned', 'Pickup', 'Completed'];
    const stepIndex = status => {
      if (status === 'COMPLETED') return 4;
      if (['ARRIVED','DRIVER_EN_ROUTE','IN_PROGRESS'].includes(status)) return 3;
      if (status === 'ASSIGNED') return 2;
      if (status === 'CONFIRMED') return 1;
      return 0;
    };
    const render = () => {
      const list = modal.querySelector('#trip-list');
      const visible = bookings.filter(b => filter === 'all' || (filter === 'past' ? isPast(b) : !isPast(b)));
      if (!visible.length) {
        list.innerHTML = '<div class="bg-white border rounded-2xl p-8 text-center"><p class="font-bold">No trips in this category</p><p class="text-sm text-gray-600 mt-2">Your booking inquiries will appear here when you are signed in.</p></div>';
        return;
      }
      list.innerHTML = visible.map(b => {
        const status = b.status || 'PENDING';
        const cancelled = status === 'CANCELLED' || status === 'NO_SHOW';
        const level = stepIndex(status);
        const ref = escapeHtml(b.voucher_code || b.voucherCode || '—');
        const route = escapeHtml(b.pickup || 'Pickup pending') +
          (b.destination ? ' → ' + escapeHtml(b.destination) : '');
        const steps = cancelled
          ? '<p class="text-sm font-bold text-red-700">This request was cancelled or marked as a no-show.</p>'
          : `<ol class="flex flex-wrap gap-2" aria-label="Booking progress">${stepLabels.map((label, i) =>
            `<li class="text-xs rounded-full px-3 py-1 ${i <= level ? 'bg-green-100 text-green-800' : 'bg-stone-100 text-gray-500'}">${label}</li>`
          ).join('')}</ol>`;
        const driver = b.driver_name
          ? `<p class="mt-3 text-sm"><strong>Driver:</strong> ${escapeHtml(b.driver_name)}${b.driver_phone ? ' · ' + escapeHtml(b.driver_phone) : ''}${b.driver_plate ? ' · ' + escapeHtml(b.driver_plate) : ''}</p>`
          : '<p class="mt-3 text-sm text-gray-600">Driver information will appear after assignment.</p>';
        return `<article class="bg-white border border-[#E8E4DE] rounded-2xl p-5 mb-4 shadow-sm">
          <div class="flex justify-between items-start gap-3 flex-wrap">
            <div><p class="text-xs text-gray-500 font-bold">Booking ${ref}</p>
              <h3 class="text-lg font-bold mt-1">${route}</h3>
              <p class="text-sm text-gray-600 mt-1">${formatDate(b.date_time)} · ${escapeHtml(b.vehicle || 'Vehicle pending')}</p></div>
            <span class="inline-block px-3 py-1 rounded-full text-xs font-bold ${statusClass(status)}">${escapeHtml(status.replace(/_/g, ' '))}</span>
          </div>
          <div class="mt-4">${steps}</div>
          ${!cancelled ? driver : ''}
          <details class="mt-4 border-t pt-3">
            <summary class="cursor-pointer text-sm font-bold text-[#E31E24]">Booking details</summary>
            <div class="text-sm mt-3 space-y-1">
              <p><strong>Service:</strong> ${escapeHtml(b.booking_type || 'Transport inquiry')}</p>
              <p><strong>Fare:</strong> ${escapeHtml(b.fare || 'Pending dispatch quote')} (subject to confirmation)</p>
              <p><strong>Payment:</strong> After service · no prepayment</p>
              ${b.flight_no ? `<p><strong>Flight:</strong> ${escapeHtml(b.flight_no)}</p>` : ''}
            </div>
          </details>
        </article>`;
      }).join('');
    };
    const refresh = async () => {
      const list = modal.querySelector('#trip-list');
      list.textContent = 'Checking latest trip status…';
      try {
        const data = await api('/customer/bookings');
        bookings = Array.isArray(data.bookings) ? data.bookings : [];
        render();
      } catch (err) {
        list.textContent = 'Could not load your trips: ' + err.message;
      }
    };
    modal.querySelector('#close-bookings').addEventListener('click', close);
    modal.querySelector('#refresh-trips').addEventListener('click', refresh);
    modal.querySelector('#book-another-trip').addEventListener('click', close);
    modal.querySelectorAll('.trip-filter').forEach(button => {
      button.addEventListener('click', () => {
        filter = button.dataset.tripFilter;
        modal.querySelectorAll('.trip-filter').forEach(btn => {
          const active = btn === button;
          btn.setAttribute('aria-pressed', String(active));
          btn.classList.toggle('bg-[#E31E24]', active);
          btn.classList.toggle('text-white', active);
          btn.classList.toggle('bg-white', !active);
        });
        render();
      });
    });
    modal.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    modal.querySelector('#close-bookings').focus();
    await refresh();
  }

  function statusClass(status) {
    if (status === 'COMPLETED') return 'bg-green-100 text-green-700';
    if (status === 'CANCELLED' || status === 'NO_SHOW') return 'bg-red-100 text-red-700';
    if (['DRIVER_EN_ROUTE','ARRIVED','IN_PROGRESS'].includes(status)) return 'bg-green-100 text-green-700';
    if (status === 'CONFIRMED' || status === 'ASSIGNED') return 'bg-blue-100 text-blue-700';
    return 'bg-yellow-100 text-yellow-700';
  }

  function openProfileModal() {
    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 stb-profile-modal';
    modal.innerHTML = `
      <div class="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 relative">
        <button class="absolute top-4 right-4 text-gray-500 hover:text-black" id="close-profile"><span class="material-symbols-outlined">close</span></button>
        <h2 class="font-display text-xl font-bold mb-4">My Profile</h2>
        <form id="profile-form" class="space-y-4">
          <div><label class="block text-xs font-bold uppercase text-gray-500 mb-1">Name</label><input type="text" id="profile-name" class="w-full border border-[#E8E4DE] rounded-xl px-4 py-3 font-semibold" value="${escapeHtml(customer.name || '')}"></div>
          <div><label class="block text-xs font-bold uppercase text-gray-500 mb-1">Phone</label><input type="tel" id="profile-phone" class="w-full border border-[#E8E4DE] rounded-xl px-4 py-3 font-semibold" value="${escapeHtml(customer.phone || '')}"></div>
          <div><label class="block text-xs font-bold uppercase text-gray-500 mb-1">WhatsApp</label><input type="tel" id="profile-whatsapp" class="w-full border border-[#E8E4DE] rounded-xl px-4 py-3 font-semibold" value="${escapeHtml(customer.whatsapp || '')}"></div>
          <button type="submit" class="w-full bg-[#E31E24] text-white font-bold py-3 rounded-xl shadow-lg hover:brightness-95">Save</button>
        </form>
      </div>`;
    document.body.appendChild(modal);
    $('#close-profile').addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    $('#profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const data = await api('/customer/profile', {
          method: 'PUT',
          body: JSON.stringify({
            name: $('#profile-name').value.trim(),
            phone: $('#profile-phone').value.trim(),
            whatsapp: $('#profile-whatsapp').value.trim()
          })
        });
        customer = data.customer;
        updateAccountUI();
        modal.remove();
      } catch (err) { alert(err.message); }
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(err => console.warn('[SW] registration failed', err));
    }
  }

  function init() {
    bindAccountMenu();
    loadConfig();
    loadSession();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
