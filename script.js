/* ==========================================================
   LIFELINK AI — SUPABASE EDITION
   ========================================================== */

// 1. ADD YOUR SUPABASE PROJECT DETAILS
const SUPABASE_URL = "https://ynxfzuoittojnsynoihe.supabase.co";
const SUPABASE_KEY = "sb_publishable_y1JiwGQ8_Q_2uh9uiyV8OQ_5IEUBzUx";

// Supabase client
const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

let map;
let markers = [];
let mapLoaded = false;
let donors = [];
let emergencies = [];

// ---------- HELPERS ----------

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function showMessage(message) {
  alert(message);
}

// ---------- DATABASE ----------

async function loadDonors() {
  const { data, error } = await supabaseClient
    .from("donors")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Donor loading error:", error);
    donors = [];
    return [];
  }

  donors = (data || []).map((d) => ({
    id: d.id,
    name: d.full_name,
    phone: d.phone || "",
    blood: d.blood_group,
    location: [d.area, d.city].filter(Boolean).join(", "),
    latitude: d.latitude,
    longitude: d.longitude,
    availability: d.available ? "available" : "unavailable",
    lastDonationDate: d.last_donation_date,
    createdAt: d.created_at
  }));

  return donors;
}

async function loadEmergencies() {
  const { data, error } = await supabaseClient
    .from("emergency_requests")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Emergency loading error:", error);
    emergencies = [];
    return [];
  }

  emergencies = (data || []).map((e) => ({
    id: e.id,
    patient: e.patient_name,
    bloodGroup: e.blood_group,
    location: e.location,
    note: e.notes || "",
    createdAt: e.created_at
  }));

  return emergencies;
}

// ---------- DASHBOARD ----------

async function renderStats() {
  const donorData = await loadDonors();
  const emergencyData = await loadEmergencies();

  document.getElementById("totalDonorsStat").textContent = donorData.length;
  document.getElementById("dashboardDonors").textContent = donorData.length;
  document.getElementById("dashboardRequests").textContent = emergencyData.length;
  document.getElementById("dashboardAlerts").textContent = emergencyData.length;
  document.getElementById("alertsStat").textContent = emergencyData.length;

  // Real lives-saved data is not tracked yet.
  document.getElementById("livesSavedStat").textContent = "—";

  document.getElementById("dashboardNearby").textContent =
    donorData.filter((d) => d.availability === "available").length;
}

// ---------- EMERGENCY LIST ----------

async function renderEmergencyList() {
  const data = await loadEmergencies();
  const list = document.getElementById("emergencyList");

  if (!data.length) {
    list.innerHTML = `
      <div class="alert-item">
        <strong>No emergency alerts</strong>
        <p>No requests are currently listed.</p>
      </div>`;
    return;
  }

  list.innerHTML = data.slice(0, 4).map((e) => `
    <div class="alert-item">
      <strong>${escapeHTML(e.patient)}</strong>
      <p><strong>Blood:</strong> ${escapeHTML(e.bloodGroup)}
      · <strong>Location:</strong> ${escapeHTML(e.location)}</p>
      <p>${escapeHTML(e.note)}</p>
    </div>
  `).join("");
}

// ---------- SEARCH RESULTS ----------

function setStatusBadge(status) {
  return `<span class="badge ${escapeHTML(status)}">${escapeHTML(status)}</span>`;
}

function renderSearchResults(results) {
  const container = document.getElementById("result");

  if (!results.length) {
    container.innerHTML = `
      <div class="result-card">
        <strong>No donors found</strong>
        <div class="result-meta">
          <span>Try another blood group or location.</span>
        </div>
      </div>`;
    return;
  }

  container.innerHTML = results.map((d) => `
    <div class="result-card">
      <strong>${escapeHTML(d.name)}</strong>
      <div class="result-meta">
        <span>${escapeHTML(d.blood)}</span>
        <span>${escapeHTML(d.location || "Location unavailable")}</span>
      </div>
      <div class="result-meta">
        <span>${escapeHTML(d.phone || "Contact unavailable")}</span>
        <span>${Number.isFinite(d.distanceKm)
          ? d.distanceKm.toFixed(1) + " km away"
          : "Distance unavailable"}</span>
      </div>
      <div class="result-meta">
        ${setStatusBadge(d.availability)}
      </div>
    </div>
  `).join("");
}

// ---------- DISTANCE ----------

function getDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const rad = (n) => n * Math.PI / 180;

  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) *
    Math.sin(dLon / 2) ** 2;

  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function findDonorsByQuery(filters = {}) {
  let results = donors.filter((d) => {
    const bloodMatch = !filters.blood || d.blood === filters.blood;
    const locationMatch = !filters.location ||
      d.location.toLowerCase().includes(filters.location.toLowerCase());
    const availableMatch = !filters.availableOnly ||
      d.availability === "available";

    return bloodMatch && locationMatch && availableMatch;
  });

  if (filters.nearMe && filters.userCoords) {
    results = results.map((d) => {
      const hasCoords = d.latitude != null && d.longitude != null;

      return {
        ...d,
        distanceKm: hasCoords
          ? getDistanceKm(
              filters.userCoords.latitude,
              filters.userCoords.longitude,
              d.latitude,
              d.longitude
              )
          : Infinity
      };
    })
    .filter((d) => d.distanceKm <= 30)
    .sort((a, b) => a.distanceKm - b.distanceKm);
  }

  return results;
}

// ---------- GOOGLE MAP ----------

function initMap() {
  const mapContainer = document.getElementById("map");
  if (!mapContainer) return;

  if (typeof google === "undefined" || !google.maps) {
    mapContainer.innerHTML = `
      <div style="display:grid;place-items:center;height:100%;color:#a6b1c6;">
        Map is loading or unavailable.
      </div>`;
    return;
  }

  if (mapLoaded) return;

  map = new google.maps.Map(mapContainer, {
    center: { lat: 17.6868, lng: 83.2185 },
    zoom: 11
  });

  mapLoaded = true;
  showMarkers(donors.slice(0, 6));
}

function clearMarkers() {
  markers.forEach((marker) => marker.setMap(null));
  markers = [];
}

function showMarkers(list) {
  if (!map || !mapLoaded) return;

  clearMarkers();

  list.forEach((d) => {
    if (d.latitude == null || d.longitude == null) return;

    const marker = new google.maps.Marker({
      map,
      position: { lat: Number(d.latitude), lng: Number(d.longitude) },
      title: `${d.blood} donor`
    });

    const info = new google.maps.InfoWindow({
      content: `<div><strong>${escapeHTML(d.blood)} donor</strong><br>${escapeHTML(d.location)}<br>${escapeHTML(d.availability)}</div>`
    });

    marker.addListener("click", () => info.open({ anchor: marker, map }));
    markers.push(marker);
  });

  if (list.length && list[0].latitude != null && list[0].longitude != null) {
    map.setCenter({
      lat: Number(list[0].latitude),
      lng: Number(list[0].longitude)
    });
  }
}

// ---------- GPS ----------

function getUserLocation(callback) {
  if (!navigator.geolocation) {
    showMessage("GPS is not supported on this device.");
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (position) => {
      const coords = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      };

      document.getElementById("latitude").value = coords.latitude;
      document.getElementById("longitude").value = coords.longitude;

      callback(coords);
    },
    () => showMessage("Location permission denied. Please try again."),
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

// ---------- REGISTER DONOR ----------

async function handleRegistration(event) {
  event.preventDefault();

  const name = document.getElementById("name").value.trim();
  const age = Number(document.getElementById("age").value);
  const blood = document.getElementById("bloodGroup").value;
  const phone = document.getElementById("phone").value.trim();
  const location = document.getElementById("location").value.trim();
  const availability = document.getElementById("availability").value;
  const lastDays = Number(document.getElementById("lastDonationDays").value);

  const latitude = document.getElementById("latitude").value;
  const longitude = document.getElementById("longitude").value;

  if (!name || !blood || !phone || !location) {
    showMessage("Please fill in all required donor details.");
    return;
  }

  if (age < 18 || age > 65) {
    showMessage("Donor age must be between 18 and 65 years.");
    return;
  }

  const lastDonationDate = new Date();
  lastDonationDate.setDate(lastDonationDate.getDate() - lastDays);

  const payload = {
    full_name: name,
    phone: phone,
    blood_group: blood,
    city: location,
    area: null,
    latitude: latitude ? Number(latitude) : null,
    longitude: longitude ? Number(longitude) : null,
    available: availability === "available",
    last_donation_date: lastDonationDate.toISOString().slice(0, 10)
  };

  const { error } = await supabaseClient
    .from("donors")
    .insert(payload);

  if (error) {
    console.error(error);
    showMessage("Registration failed: " + error.message);
    return;
  }

  await loadDonors();
  await renderStats();

  renderSearchResults(findDonorsByQuery({ blood }));

  if (mapLoaded) showMarkers(donors.slice(0, 6));

  event.target.reset();
  showMessage("Donor registered successfully!");
}

// ---------- SEARCH ----------

async function handleSearch() {
  await loadDonors();

  const blood = document.getElementById("searchBlood").value;
  const location = document.getElementById("searchLocation").value.trim();

  const results = findDonorsByQuery({ blood, location });
  renderSearchResults(results);
  showMarkers(results.slice(0, 6));
}

async function handleNearMe() {
  await loadDonors();

  const blood = document.getElementById("searchBlood").value;

  getUserLocation((coords) => {
    const results = findDonorsByQuery({
      blood,
      nearMe: true,
      userCoords: coords,
      availableOnly: true
    });

    renderSearchResults(results);
    showMarkers(results.slice(0, 10));
  });
}

// ---------- EMERGENCY REQUEST ----------

async function handleEmergencyRequest(event) {
  event.preventDefault();

  const emergency = {
    patient_name: document.getElementById("requesterName").value.trim(),
    blood_group: document.getElementById("requestBloodGroup").value,
    location: document.getElementById("requestLocation").value.trim(),
    notes: document.getElementById("requestNotes").value.trim() ||
      "Immediate support required"
  };

  if (!emergency.patient_name || !emergency.blood_group || !emergency.location) {
    showMessage("Please complete all emergency request details.");
    return;
  }

  const { error } = await supabaseClient
    .from("emergency_requests")
    .insert(emergency);

  if (error) {
    console.error(error);
    showMessage("Emergency request failed: " + error.message);
    return;
  }

  await renderEmergencyList();
  await renderStats();

  event.target.reset();
  showMessage("Emergency request submitted!");
}

// ---------- EVENTS ----------

function registerEventHandlers() {
  document.getElementById("registerForm")
    .addEventListener("submit", handleRegistration);

  document.getElementById("searchBtn")
    .addEventListener("click", handleSearch);

  document.getElementById("nearMeBtn")
    .addEventListener("click", handleNearMe);

  document.getElementById("locateBtn")
    .addEventListener("click", () => getUserLocation(() => {}));

  document.getElementById("emergencyForm")
    .addEventListener("submit", handleEmergencyRequest);
}

// ---------- START ----------

async function bootstrap() {
  registerEventHandlers();

  await loadDonors();
  await loadEmergencies();

  renderStats();
  renderEmergencyList();
  renderSearchResults(donors.slice(0, 3));

  initMap();
}

window.addEventListener("DOMContentLoaded", bootstrap);
window.addEventListener("load", initMap);
