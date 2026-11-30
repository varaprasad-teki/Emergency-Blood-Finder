/* ==========================================================
   LIFELINK AI — SUPABASE + GPS + MANUAL LOCATION SEARCH
   ========================================================== */

// 1. SUPABASE CONFIGURATION
const SUPABASE_URL = "https://ynxfzuoittojnsynoihe.supabase.co";
const SUPABASE_KEY = "sb_publishable_y1JiwGQ8_Q_2uh9uiyV8OQ_5IEUBzUx";
const GEOAPIFY_API_KEY = "eeb20a42d82a430da9bba499d20aebfd";

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

// 2. GLOBAL VARIABLES
let map = null;
let markers = [];
let userMarker = null;
let userCoords = null;
let donors = [];
let emergencies = [];
let selectedMapPlace = "";

const MAX_DISTANCE_KM = 30;


// ---------- HELPERS ----------

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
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

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

function hasValidCoordinates(donor) {
  return (
    donor.latitude !== null &&
    donor.longitude !== null &&
    donor.latitude !== undefined &&
    donor.longitude !== undefined &&
    Number.isFinite(Number(donor.latitude)) &&
    Number.isFinite(Number(donor.longitude)) &&
    Number(donor.latitude) >= -90 &&
    Number(donor.latitude) <= 90 &&
    Number(donor.longitude) >= -180 &&
    Number(donor.longitude) <= 180
  );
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

  donors = (data || []).map(d => ({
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

  emergencies = (data || []).map(e => ({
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

  setText("totalDonorsStat", donorData.length);
  setText("dashboardDonors", donorData.length);
  setText("dashboardRequests", emergencyData.length);
  setText("dashboardAlerts", emergencyData.length);
  setText("alertsStat", emergencyData.length);

  setText("livesSavedStat", "—");

  setText(
    "dashboardNearby",
    donorData.filter(d => d.availability === "available").length
  );
}


// ---------- EMERGENCY LIST ----------

async function renderEmergencyList() {
  const data = await loadEmergencies();
  const list = document.getElementById("emergencyList");

  if (!list) return;

  if (!data.length) {
    list.innerHTML = `
      <div class="alert-item">
        <strong>No emergency alerts</strong>
        <p>No requests are currently listed.</p>
      </div>`;
    return;
  }

  list.innerHTML = data.slice(0, 4).map(e => `
    <div class="alert-item">
      <strong>${escapeHTML(e.patient)}</strong>
      <p>
        <strong>Blood:</strong> ${escapeHTML(e.bloodGroup)}
        · <strong>Location:</strong> ${escapeHTML(e.location)}
      </p>
      <p>${escapeHTML(e.note)}</p>
    </div>
  `).join("");
}


// ---------- DISTANCE CALCULATION ----------

function getDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const rad = n => n * Math.PI / 180;

  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) *
    Math.cos(rad(lat2)) *
    Math.sin(dLon / 2) ** 2;

  return R * 2 * Math.atan2(
    Math.sqrt(a),
    Math.sqrt(1 - a)
  );
}


// ---------- GPS LOCATION ----------

function getUserLocation(callback) {
  if (!navigator.geolocation) {
    showMessage("Location is not supported on this device.");
    return;
  }

  if (!window.isSecureContext) {
    showMessage("Please open the website using HTTPS to use location.");
    return;
  }

  navigator.geolocation.getCurrentPosition(
    position => {
      const coords = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy
      };

      if (coords.accuracy > 10000) {
        const proceed = confirm(
          `Your location is approximate (accuracy about ${(coords.accuracy / 1000).toFixed(1)} km). You can search your village/town manually instead. Continue with approximate location?`
        );

        if (!proceed) {
          setText(
            "mapStatus",
            "Location accuracy is low. Search your village or town manually."
          );
          setText(
            "manualLocationStatus",
            "Please enter your village or town name below."
          );
          return;
        }
      }

      callback(coords);
    },

    error => {
      console.error("Location error:", error);

      let message = "Unable to detect your location.";

      if (error.code === 1) {
        message = "Location permission denied. Please allow location access.";
      } else if (error.code === 2) {
        message = "Your location is unavailable. Please enable location services.";
      } else if (error.code === 3) {
        message = "Location request timed out. Please try again.";
      }

      showMessage(message);

      setText(
        "manualLocationStatus",
        "You can search your village or town instead."
      );
    },

    {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0
    }
  );
}


// ---------- DONOR LOCATION DETECTION ----------

function handleDonorLocation() {
  const button = document.getElementById("locateBtn");
  const status = document.getElementById("locationStatus");

  if (button) button.disabled = true;

  if (status) {
    status.textContent = "Detecting your location...";
  }

  getUserLocation(coords => {
    document.getElementById("latitude").value = coords.latitude;
    document.getElementById("longitude").value = coords.longitude;

    if (status) {
      status.textContent =
        `Location detected (accuracy ~${Math.round(coords.accuracy)} m).`;
    }

    if (button) button.disabled = false;
  });

  setTimeout(() => {
    if (button) button.disabled = false;
  }, 21000);
}


// ---------- DONOR REGISTRATION ----------

async function handleRegistration(event) {
  event.preventDefault();

  const name = document.getElementById("name").value.trim();
  const age = Number(document.getElementById("age").value);
  const blood = document.getElementById("bloodGroup").value;
  const phone = document.getElementById("phone").value.trim();
  const location = document.getElementById("location").value.trim();
  const availability = document.getElementById("availability").value;

  const lastDays = Number(
    document.getElementById("lastDonationDays").value
  );

  const latitude = document.getElementById("latitude").value;
  const longitude = document.getElementById("longitude").value;

  if (!name || !blood || !phone || !location) {
    showMessage("Please fill in all required donor details.");
    return;
  }

  if (!Number.isFinite(age) || age < 18 || age > 65) {
    showMessage("Donor age must be between 18 and 65 years.");
    return;
  }

  if (!latitude || !longitude) {
    showMessage("Please detect your location before registering.");
    return;
  }

  if (!Number.isFinite(lastDays) || lastDays < 0) {
    showMessage("Please enter a valid last donation period.");
    return;
  }

  const lastDonationDate = new Date();
  lastDonationDate.setDate(
    lastDonationDate.getDate() - lastDays
  );

  const payload = {
    full_name: name,
    phone: phone,
    blood_group: blood,
    city: location,
    area: null,
    latitude: Number(latitude),
    longitude: Number(longitude),
    available: availability === "available",
    last_donation_date: lastDonationDate.toISOString().slice(0, 10)
  };

  const button = event.submitter;
  if (button) button.disabled = true;

  const { error } = await supabaseClient
    .from("donors")
    .insert(payload);

  if (button) button.disabled = false;

  if (error) {
    console.error("Registration error:", error);
    showMessage("Registration failed: " + error.message);
    return;
  }

  await loadDonors();
  await renderStats();

  renderSearchResults(
    findDonorsByQuery({ blood })
  );

  updateDonorMap();

  event.target.reset();

  setText(
    "locationStatus",
    "Please detect your location before registering."
  );

  showMessage("Donor registered successfully!");
}


// ---------- DONOR SEARCH ----------

function findDonorsByQuery(filters = {}) {
  let results = donors.filter(d => {
    const bloodMatch =
      !filters.blood || d.blood === filters.blood;

    const locationMatch =
      !filters.location ||
      (d.location || "").toLowerCase().includes(
        filters.location.toLowerCase()
      );

    const availableMatch =
      !filters.availableOnly ||
      d.availability === "available";

    return bloodMatch && locationMatch && availableMatch;
  });

  if (filters.nearMe && filters.userCoords) {
    results = results
      .map(d => ({
        ...d,
        distanceKm: hasValidCoordinates(d)
          ? getDistanceKm(
              filters.userCoords.latitude,
                filters.userCoords.longitude,
                Number(d.latitude),
                Number(d.longitude)
              )
          : Infinity
      }))
      .filter(d => d.distanceKm <= MAX_DISTANCE_KM)
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }

  return results;
}


// ---------- SEARCH RESULT DISPLAY ----------

function setStatusBadge(status) {
  return `
    <span class="badge ${escapeHTML(status)}">
      ${escapeHTML(status)}
    </span>`;
}

function renderSearchResults(results) {
  const container = document.getElementById("result");

  if (!container) return;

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

  container.innerHTML = results.map(d => `
    <div class="result-card">
      <strong>${escapeHTML(d.name)}</strong>

      <div class="result-meta">
        <span>${escapeHTML(d.blood)}</span>
        <span>${escapeHTML(d.location || "Location unavailable")}</span>
      </div>

      <div class="result-meta">
        <span>
          ${Number.isFinite(d.distanceKm)
            ? d.distanceKm.toFixed(1) + " km away"
            : "Distance unavailable"}
        </span>
      </div>

      <div class="result-meta">
        ${setStatusBadge(d.availability)}
      </div>
    </div>
  `).join("");
}

async function handleSearch() {
  await loadDonors();

  const blood = document.getElementById("searchBlood").value;
  const location = document.getElementById("searchLocation").value.trim();

  const results = findDonorsByQuery({
    blood,
    location
  });

  renderSearchResults(results);

  if (userCoords) {
    updateDonorMap();
  }
}

async function handleNearMe() {
  const button = document.getElementById("nearMeBtn");

  if (button) button.disabled = true;

  getUserLocation(async coords => {
    userCoords = coords;
    selectedMapPlace = "";

    await loadDonors();

    const blood = document.getElementById("searchBlood").value;

    const results = findDonorsByQuery({
      blood,
      nearMe: true,
      userCoords: coords,
      availableOnly: true
    });

    renderSearchResults(results);
    updateDonorMap();

    if (button) button.disabled = false;
  });

  setTimeout(() => {
    if (button) button.disabled = false;
  }, 21000);
}


// ---------- MAP INITIALIZATION ----------

function initMap() {
  const mapContainer = document.getElementById("map");

  if (!mapContainer || !window.L) {
    console.error("Leaflet map library not available.");
    setText("mapStatus", "Map library could not be loaded.");
    return;
  }

  if (map) return;

  map = L.map("map").setView([17.6868, 83.2185], 11);

  L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    }
  ).addTo(map);

  setText(
    "mapStatus",
    "Map ready. Use GPS or search your village/town."
  );

  setTimeout(() => map.invalidateSize(), 300);
}


// ---------- CLEAR DONOR MARKERS ----------

function clearMarkers() {
  markers.forEach(marker => map.removeLayer(marker));
  markers = [];
}


// ---------- USER LOCATION MARKER ----------

function showUserLocation(coords, label = "Selected location") {
  if (!map) return;

  const position = [
    coords.latitude,
    coords.longitude
  ];

  if (userMarker) {
    map.removeLayer(userMarker);
  }

  userMarker = L.circleMarker(position, {
    radius: 9,
    color: "#ffffff",
    weight: 3,
    fillColor: "#2563eb",
    fillOpacity: 1
  }).addTo(map);

  userMarker.bindPopup(escapeHTML(label));
  map.setView(position, 13);
}


// ---------- NEAREST DONOR MAP ----------

function updateDonorMap() {
  if (!map) return;

  clearMarkers();

  if (!userCoords) {
    setText(
      "mapStatus",
      "Use My Location or search your village/town to find donors."
    );
    return;
  }

  const selectedBlood =
    document.getElementById("mapBloodGroup")?.value || "";

  const nearby = donors
    .filter(d =>
      d.availability === "available" &&
      (!selectedBlood || d.blood === selectedBlood) &&
      hasValidCoordinates(d)
    )
    .map(d => ({
      ...d,
      distanceKm: getDistanceKm(
        userCoords.latitude,
        userCoords.longitude,
        Number(d.latitude),
        Number(d.longitude)
      )
    }))
    .filter(d => d.distanceKm <= MAX_DISTANCE_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  showUserLocation(
    userCoords,
    selectedMapPlace || "Your current location"
  );

  nearby.forEach(d => {
    const marker = L.circleMarker(
      [Number(d.latitude), Number(d.longitude)],
      {
        radius: 8,
        color: "#ffffff",
        weight: 2,
        fillColor: "#dc2626",
        fillOpacity: 0.9
      }
    ).addTo(map);

    marker.bindPopup(`
      <strong>${escapeHTML(d.blood)} Donor</strong><br>
      ${escapeHTML(d.location || "Area unavailable")}<br>
      ${d.distanceKm.toFixed(1)} km away
    `);

    markers.push(marker);
  });

  renderNearbyDonorList(nearby);

  setText(
    "mapStatus",
    nearby.length
      ? `${nearby.length} available donor(s) found within ${MAX_DISTANCE_KM} km of ${selectedMapPlace || "your location"}.`
      : `No available donors found within ${MAX_DISTANCE_KM} km of ${selectedMapPlace || "your location"}.`
  );
}


// ---------- NEARBY DONOR LIST ----------

function renderNearbyDonorList(results) {
  const container = document.getElementById("nearbyDonorList");

  if (!container) return;

  if (!results.length) {
    container.innerHTML = `
      <div class="result-card">
        <strong>No nearby donors found</strong>
        <p>Try another blood group or search a different area.</p>
      </div>`;
    return;
  }

  container.innerHTML = results.map(d => `
    <div class="result-card">
      <strong>${escapeHTML(d.blood)} donor</strong>

      <div class="result-meta">
        <span>${escapeHTML(d.location || "Area unavailable")}</span>
        <span>${d.distanceKm.toFixed(1)} km away</span>
      </div>

      <div class="result-meta">
        ${setStatusBadge(d.availability)}
      </div>
    </div>
  `).join("");
}


// ---------- MANUAL LOCATION SEARCH ----------

async function handleManualLocationSearch() {
  const input = document.getElementById("manualLocationInput");
  const button = document.getElementById("manualLocationBtn");
  const status = document.getElementById("manualLocationStatus");

  const query = input?.value.trim();

  if (!query) {
    if (status) {
      status.textContent = "Please enter a village, town or city name.";
    }
    input?.focus();
    return;
  }

  if (button) button.disabled = true;

  if (status) {
    status.textContent = "Searching for this place...";
  }

  try {
    const url =
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=1&q=${encodeURIComponent(query)}, Andhra Pradesh, India`;

    const response = await fetch(url, {
      headers: {
        Accept: "application/json"
      }
    });

    if (!response.ok) {
      throw new Error("Location search service temporarily unavailable.");
    }

    const places = await response.json();

    if (!places.length) {
      if (status) {
        status.textContent =
          "Place not found. Try another spelling or add a nearby town/district.";
      }
      return;
    }

    const place = places[0];

    const coords = {
      latitude: Number(place.lat),
      longitude: Number(place.lon)
    };

    if (
      !Number.isFinite(coords.latitude) ||
      !Number.isFinite(coords.longitude)
    ) {
      throw new Error("Invalid location coordinates received.");
    }

    userCoords = coords;

    selectedMapPlace = place.display_name
      .split(",")
      .slice(0, 3)
      .join(", ");

    await loadDonors();
    updateDonorMap();

    if (status) {
      status.textContent = `Map moved to: ${place.display_name}`;
    }

  } catch (error) {
    console.error("Location search error:", error);

    if (status) {
      status.textContent =
        error.message || "Could not search location. Please try again.";
    }

  } finally {
    if (button) button.disabled = false;
  }
}


// ---------- MAP LOCATION BUTTON ----------

async function handleMapLocation() {
  const button = document.getElementById("mapLocateBtn");

  if (button) button.disabled = true;

  setText("mapStatus", "Detecting your current location...");

  getUserLocation(async coords => {
    userCoords = coords;
    selectedMapPlace = "";

    await loadDonors();
    updateDonorMap();

    setText(
      "manualLocationStatus",
      "GPS location selected. You can also search a village/town."
    );

    if (button) button.disabled = false;
  });

  setTimeout(() => {
    if (button) button.disabled = false;
  }, 21000);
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

  if (
    !emergency.patient_name ||
    !emergency.blood_group ||
    !emergency.location
  ) {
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


// ---------- EVENT HANDLERS ----------

function registerEventHandlers() {
  document.getElementById("registerForm")
    ?.addEventListener("submit", handleRegistration);

  document.getElementById("searchBtn")
    ?.addEventListener("click", handleSearch);

  document.getElementById("nearMeBtn")
    ?.addEventListener("click", handleNearMe);

  document.getElementById("locateBtn")
    ?.addEventListener("click", handleDonorLocation);

  document.getElementById("mapLocateBtn")
    ?.addEventListener("click", handleMapLocation);

  document.getElementById("manualLocationBtn")
    ?.addEventListener("click", handleManualLocationSearch);

  document.getElementById("manualLocationInput")
    ?.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        handleManualLocationSearch();
      }
    });

  document.getElementById("mapBloodGroup")
    ?.addEventListener("change", updateDonorMap);

  document.getElementById("emergencyForm")
    ?.addEventListener("submit", handleEmergencyRequest);
}


// ---------- APPLICATION START ----------

async function bootstrap() {
  registerEventHandlers();
  initMap();

  await loadDonors();
  await loadEmergencies();

  await renderStats();
  await renderEmergencyList();

  renderSearchResults(donors.slice(0, 3));

  if (map) {
    updateDonorMap();
  }
}

window.addEventListener("DOMContentLoaded", bootstrap);
