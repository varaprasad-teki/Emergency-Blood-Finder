/* ==========================================================
   LIFELINK AI — SUPABASE + GPS + GEOAPIFY AUTOCOMPLETE
   ========================================================== */

// 1. CONFIGURATION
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

let registrationAutocompleteTimer = null;
let registrationAutocompleteController = null;
let registrationSuggestions = [];
let registrationSelectedSuggestionIndex = -1;

let autocompleteTimer = null;
let autocompleteController = null;
let selectedSuggestionIndex = -1;
let currentSuggestions = [];

const MAX_DISTANCE_KM = 200;


// ==========================================================
// HELPERS
// ==========================================================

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


// ==========================================================
// DATABASE
// ==========================================================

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


// ==========================================================
// DASHBOARD
// ==========================================================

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


// ==========================================================
// EMERGENCY LIST
// ==========================================================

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


// ==========================================================
// DISTANCE
// ==========================================================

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


// ==========================================================
// GPS
// ==========================================================

function getUserLocation(callback) {
  if (!navigator.geolocation) {
    showMessage("Location is not supported on this device.");
    return;
  }

  if (!window.isSecureContext) {
    showMessage("Please open the website using HTTPS.");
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
          `Your location is approximate (about ${(coords.accuracy / 1000).toFixed(1)} km). Continue?`
        );

        if (!proceed) {
          setText("mapStatus", "Location accuracy is low. Search manually.");
          setText("manualLocationStatus", "Enter your village or town below.");
          return;
        }
      }

      callback(coords);
    },

    error => {
      console.error("Location error:", error);

      let message = "Unable to detect your location.";

      if (error.code === 1) {
        message = "Location permission denied.";
      } else if (error.code === 2) {
        message = "Location unavailable. Enable location services.";
      } else if (error.code === 3) {
        message = "Location request timed out. Try again.";
      }

      showMessage(message);
      setText("manualLocationStatus", "You can search your village or town instead.");
    },

    {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0
    }
  );
}


// ==========================================================
// DONOR LOCATION
// ==========================================================

async function handleDonorLocation() {
  const button = document.getElementById("locateBtn");
  const status = document.getElementById("locationStatus");
  const locationInput = document.getElementById("location");

  if (button) button.disabled = true;
  if (status) status.textContent = "Detecting your location...";

  getUserLocation(async coords => {
    const latInput = document.getElementById("latitude");
    const lonInput = document.getElementById("longitude");

    if (latInput) latInput.value = coords.latitude;
    if (lonInput) lonInput.value = coords.longitude;

    if (status) status.textContent = "Finding your location name...";

    try {
      const url = new URL("https://api.geoapify.com/v1/geocode/reverse");
      url.searchParams.set("lat", coords.latitude);
      url.searchParams.set("lon", coords.longitude);
      url.searchParams.set("format", "json");
      url.searchParams.set("apiKey", GEOAPIFY_API_KEY);

      const response = await fetch(url.toString());

      if (!response.ok) {
        throw new Error("Reverse geocoding failed");
      }

      const data = await response.json();
      const place = data.results?.[0];

      if (place && locationInput) {
        const placeName =
          place.city ||
          place.town ||
          place.village ||
          place.suburb ||
          place.name ||
          place.formatted ||
          "";

        locationInput.value = placeName;

        if (status) {
          status.textContent =
            "Location detected: " + placeName +
            " (accuracy ~" + Math.round(coords.accuracy) + " m).";
        }
      } else if (status) {
        status.textContent =
          "GPS detected. Please enter your village or town name.";
      }
    } catch (error) {
      console.error("Reverse geocoding error:", error);

      if (status) {
        status.textContent =
          "GPS detected, but location name unavailable. Enter it manually.";
      }
    } finally {
      if (button) button.disabled = false;
    }
  });

  setTimeout(() => {
    if (button) button.disabled = false;
  }, 21000);
}


// ==========================================================
// DONOR REGISTRATION
// ==========================================================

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

  if (!name || !blood || !location) {
    showMessage("Please fill in all required donor details.");
    return;
  }

  if (!phone) {
    setText("phoneError", "Phone number is required.");
    document.getElementById("phone")?.focus();
    return;
  }

  if (!/^\d{10}$/.test(phone)) {
    setText("phoneError", "Enter exactly 10 digits.");
    document.getElementById("phone")?.focus();
    return;
  }

  setText("phoneError", "");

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

  const { data: existingPhone, error: phoneCheckError } = await supabaseClient
    .from("donors")
    .select("id")
    .eq("phone", phone)
    .maybeSingle();

  if (phoneCheckError) {
    console.error("Phone number check error:", phoneCheckError);
    setText("phoneError", "Could not verify this phone number. Please try again.");
    return;
  }

  if (existingPhone) {
    setText("phoneError", "This phone number is already registered.");
    document.getElementById("phone")?.focus();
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

  renderSearchResults(findDonorsByQuery({ blood }));
  updateDonorMap();

  event.target.reset();

  setText("locationStatus", "Please detect your location before registering.");

  showMessage("Donor registered successfully!");
}


// ==========================================================
// DONOR SEARCH
// ==========================================================

function findDonorsByQuery(filters = {}) {
  let results = donors.filter(d => {
    const bloodMatch = !filters.blood || d.blood === filters.blood;

    const locationMatch =
      !filters.location ||
      (d.location || "").toLowerCase().includes(filters.location.toLowerCase());

    const availableMatch =
      !filters.availableOnly || d.availability === "available";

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


// ==========================================================
// SEARCH RESULT DISPLAY
// ==========================================================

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

  const results = findDonorsByQuery({ blood, location });

  renderSearchResults(results);

  if (userCoords) updateDonorMap();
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


// ==========================================================
// MAP INITIALIZATION
// ==========================================================

function initMap() {
  const mapContainer = document.getElementById("map");

  if (!mapContainer || !window.L) {
    console.error("Leaflet map library not available.");
    setText("mapStatus", "Map library could not be loaded.");
    return;
  }

  if (map) return;

  map = L.map("map").setView([17.6868, 83.2185], 11);

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19
  }).addTo(map);

  setText("mapStatus", "Map ready. Use GPS or search your village/town.");

  setTimeout(() => map.invalidateSize(), 300);
}


// ==========================================================
// MAP MARKERS
// ==========================================================

function clearMarkers() {
  if (!map) return;

  markers.forEach(marker => map.removeLayer(marker));
  markers = [];
}

function showUserLocation(coords, label = "Selected location") {
  if (!map) return;

  const position = [coords.latitude, coords.longitude];

  if (userMarker) map.removeLayer(userMarker);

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


// ==========================================================
// NEAREST DONOR MAP
// ==========================================================

function updateDonorMap() {
  if (!map) return;

  clearMarkers();

  if (!userCoords) {
    setText("mapStatus", "Use My Location or search your village/town.");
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

  showUserLocation(userCoords, selectedMapPlace || "Your current location");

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


// ==========================================================
// NEARBY DONOR LIST
// ==========================================================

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


// ==========================================================
// REGISTRATION LOCATION AUTOCOMPLETE
// ==========================================================

function hideRegistrationSuggestions() {
  const box = document.getElementById("registrationLocationSuggestions");
  if (!box) return;

  box.classList.remove("show");
  box.innerHTML = "";
  registrationSuggestions = [];
  registrationSelectedSuggestionIndex = -1;
}

function handleRegistrationLocationInput() {
  const input = document.getElementById("location");
  if (!input) return;

  const query = input.value.trim();
  const latitudeInput = document.getElementById("latitude");
  const longitudeInput = document.getElementById("longitude");

  if (latitudeInput) latitudeInput.value = "";
  if (longitudeInput) longitudeInput.value = "";

  setText("locationStatus", "Select a location suggestion or detect GPS.");
  hideRegistrationSuggestions();

  if (registrationAutocompleteTimer) {
    clearTimeout(registrationAutocompleteTimer);
  }

  if (registrationAutocompleteController) {
    registrationAutocompleteController.abort();
  }

  if (query.length < 2) return;

  registrationAutocompleteTimer = setTimeout(() => {
    fetchRegistrationSuggestions(query);
  }, 350);
}

async function fetchRegistrationSuggestions(query) {
  if (registrationAutocompleteController) {
    registrationAutocompleteController.abort();
  }

  const controller = new AbortController();
  registrationAutocompleteController = controller;

  const box = document.getElementById("registrationLocationSuggestions");
  if (!box) return;

  box.innerHTML =
    '<div class="location-suggestion-empty">Searching locations...</div>';
  box.classList.add("show");

  try {
    const url = new URL("https://api.geoapify.com/v1/geocode/autocomplete");
    url.searchParams.set("text", query);
    url.searchParams.set("limit", "8");
    url.searchParams.set("format", "geojson");
    url.searchParams.set("apiKey", GEOAPIFY_API_KEY);

    const response = await fetch(url.toString(), { signal: controller.signal });

    if (!response.ok) {
      throw new Error("Location search service unavailable.");
    }

    const data = await response.json();
    renderRegistrationSuggestions(data.features || []);
  } catch (error) {
    if (error.name === "AbortError") return;

    console.error("Registration autocomplete error:", error);
    box.innerHTML =
      '<div class="location-suggestion-empty">Location search unavailable. Try again.</div>';
    box.classList.add("show");
  }
}

function renderRegistrationSuggestions(features) {
  const box = document.getElementById("registrationLocationSuggestions");
  if (!box) return;

  registrationSuggestions = features || [];
  registrationSelectedSuggestionIndex = -1;

  if (!registrationSuggestions.length) {
    box.innerHTML =
      '<div class="location-suggestion-empty">No locations found. Try another spelling.</div>';
    box.classList.add("show");
    return;
  }

  box.innerHTML = registrationSuggestions.map((feature, index) => {
    const props = feature.properties || {};
    const title =
      props.name ||
      props.city ||
      props.town ||
      props.village ||
      props.formatted ||
      "Location";

    return (
      '<div class="location-suggestion-item" data-index="' + index +
      '" role="option" aria-selected="false">' +
        '<div class="location-suggestion-title">📍 ' +
          escapeHTML(title) +
        '</div>' +
        '<div class="location-suggestion-subtitle">' +
          escapeHTML(props.formatted || "") +
        '</div>' +
      '</div>'
    );
  }).join("");

  box.classList.add("show");

  box.querySelectorAll(".location-suggestion-item").forEach(item => {
    item.addEventListener("mousedown", event => {
      event.preventDefault();
      selectRegistrationSuggestion(Number(item.dataset.index));
    });
  });
}

function selectRegistrationSuggestion(index) {
  const feature = registrationSuggestions[index];
  if (!feature) return;

  const props = feature.properties || {};
  const coordinates = feature.geometry?.coordinates;

  if (!coordinates || coordinates.length < 2) {
    setText("locationStatus", "Location coordinates unavailable.");
    return;
  }

  const longitude = Number(coordinates[0]);
  const latitude = Number(coordinates[1]);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    setText("locationStatus", "Invalid location coordinates.");
    return;
  }

  const locationInput = document.getElementById("location");
  const latitudeInput = document.getElementById("latitude");
  const longitudeInput = document.getElementById("longitude");

  if (locationInput) {
    locationInput.value =
      props.formatted ||
      props.name ||
      props.city ||
      props.town ||
      props.village ||
      "";
  }

  if (latitudeInput) latitudeInput.value = latitude;
  if (longitudeInput) longitudeInput.value = longitude;

  setText("locationStatus", "Location selected successfully. Coordinates added.");
  hideRegistrationSuggestions();
}

function handleRegistrationLocationKeyboard(event) {
  const box = document.getElementById("registrationLocationSuggestions");

  if (
    !box ||
    !box.classList.contains("show") ||
    !registrationSuggestions.length
  ) {
    return;
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    registrationSelectedSuggestionIndex = Math.min(
      registrationSelectedSuggestionIndex + 1,
      registrationSuggestions.length - 1
    );
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    registrationSelectedSuggestionIndex = Math.max(
      registrationSelectedSuggestionIndex - 1,
      0
    );
  } else if (event.key === "Enter") {
    event.preventDefault();
    if (registrationSelectedSuggestionIndex >= 0) {
      selectRegistrationSuggestion(registrationSelectedSuggestionIndex);
    }
  } else if (event.key === "Escape") {
    hideRegistrationSuggestions();
    return;
  }

  const items = box.querySelectorAll(".location-suggestion-item");
  items.forEach((item, index) => {
    const active = index === registrationSelectedSuggestionIndex;
    item.classList.toggle("active", active);
    item.setAttribute("aria-selected", active ? "true" : "false");
  });

  items[registrationSelectedSuggestionIndex]?.scrollIntoView({
    block: "nearest"
  });
}


// ==========================================================
// GEOAPIFY AUTOCOMPLETE STYLE
// ==========================================================

function addAutocompleteStyles() {
  if (document.getElementById("lifeLinkAutocompleteStyles")) return;

  const style = document.createElement("style");
  style.id = "lifeLinkAutocompleteStyles";

  style.textContent = `
    .location-search-wrapper {
      position: relative;
      flex: 1;
      min-width: 200px;
    }

    #locationSuggestions {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      z-index: 99999;
      background: #ffffff;
      color: #1f2937;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      box-shadow: 0 12px 35px rgba(0,0,0,0.16);
      max-height: 320px;
      overflow-y: auto;
      display: none;
    }

    #locationSuggestions.show {
      display: block;
    }

    .registration-location-wrapper {
      width: 100%;
      min-width: 0;
    }

    #registrationLocationSuggestions {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      z-index: 999999;
      background: #ffffff;
      color: #1f2937;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      box-shadow: 0 12px 35px rgba(0,0,0,0.16);
      max-height: 260px;
      overflow-y: auto;
      display: none;
    }

    #registrationLocationSuggestions.show {
      display: block;
    }

    .location-suggestion-item {
      padding: 12px 14px;
      cursor: pointer;
      border-bottom: 1px solid #f0f0f0;
      font-size: 14px;
      line-height: 1.45;
    }

    .location-suggestion-item:last-child {
      border-bottom: none;
    }

    .location-suggestion-item:hover,
    .location-suggestion-item.active {
      background: #f3f6ff;
    }

    .location-suggestion-title {
      font-weight: 700;
      color: #111827;
      margin-bottom: 3px;
    }

    .location-suggestion-subtitle {
      font-size: 12px;
      color: #6b7280;
    }

    .location-suggestion-icon {
      margin-right: 8px;
    }

    .location-suggestion-empty {
      padding: 14px;
      color: #6b7280;
      font-size: 13px;
    }

    .manual-location-controls {
      align-items: flex-start;
    }

    @media (max-width: 600px) {
      .location-search-wrapper {
        width: 100%;
      }
    }
  `;

  document.head.appendChild(style);
}


// ==========================================================
// GEOAPIFY AUTOCOMPLETE
// ==========================================================

function hideLocationSuggestions() {
  const box = document.getElementById("locationSuggestions");
  if (!box) return;

  box.classList.remove("show");
  box.innerHTML = "";
  currentSuggestions = [];
  selectedSuggestionIndex = -1;
}

function renderLocationSuggestions(features) {
  const box = document.getElementById("locationSuggestions");
  if (!box) return;

  currentSuggestions = features || [];
  selectedSuggestionIndex = -1;

  if (!features || !features.length) {
    box.innerHTML = `
      <div class="location-suggestion-empty">
        No locations found. Try another spelling.
      </div>`;
    box.classList.add("show");
    return;
  }

  box.innerHTML = features.map((feature, index) => {
    const props = feature.properties || {};
    const title =
      props.name ||
      props.city ||
      props.town ||
      props.village ||
      props.suburb ||
      props.formatted ||
      "Location";

    const subtitle = props.formatted || "";

    return `
      <div
        class="location-suggestion-item"
        data-index="${index}"
        role="option"
        aria-selected="false"
      >
        <div class="location-suggestion-title">
          <span class="location-suggestion-icon">📍</span>
          ${escapeHTML(title)}
        </div>
        <div class="location-suggestion-subtitle">
          ${escapeHTML(subtitle)}
        </div>
      </div>
    `;
  }).join("");

  box.classList.add("show");

  box.querySelectorAll(".location-suggestion-item").forEach(item => {
    item.addEventListener("mousedown", event => {
      // mousedown prevents input blur before suggestion selection
      event.preventDefault();

      const index = Number(item.dataset.index);
      selectLocationSuggestion(index);
    });
  });
}

async function fetchLocationSuggestions(query) {
  if (autocompleteController) {
    autocompleteController.abort();
  }

  autocompleteController = new AbortController();

  const box = document.getElementById("locationSuggestions");

  if (box) {
    box.innerHTML = `
      <div class="location-suggestion-empty">
        Searching locations...
      </div>`;
    box.classList.add("show");
  }

  try {
    const url = new URL("https://api.geoapify.com/v1/geocode/autocomplete");

    url.searchParams.set("text", query);
    url.searchParams.set("limit", "8");
    url.searchParams.set("format", "geojson");
    url.searchParams.set("apiKey", GEOAPIFY_API_KEY);

    const response = await fetch(url.toString(), {
      signal: autocompleteController.signal
    });

    if (!response.ok) {
      throw new Error(`Location API error (${response.status})`);
    }

    const data = await response.json();

    renderLocationSuggestions(data.features || []);

  } catch (error) {
    if (error.name === "AbortError") return;

    console.error("Autocomplete error:", error);

    if (box) {
      box.innerHTML = `
        <div class="location-suggestion-empty">
          Location search unavailable. Please try again.
        </div>`;
      box.classList.add("show");
    }
  }
}

function handleAutocompleteInput() {
  const input = document.getElementById("manualLocationInput");
  if (!input) return;

  const query = input.value.trim();

  hideLocationSuggestions();

  if (autocompleteTimer) clearTimeout(autocompleteTimer);

  if (query.length < 2) return;

  autocompleteTimer = setTimeout(() => {
    fetchLocationSuggestions(query);
  }, 350);
}


// ==========================================================
// SELECT A LOCATION SUGGESTION
// ==========================================================

async function selectLocationSuggestion(index) {
  const feature = currentSuggestions[index];
  if (!feature) return;

  const props = feature.properties || {};
  const coordsArray = feature.geometry?.coordinates;

  if (!coordsArray || coordsArray.length < 2) {
    setText("manualLocationStatus", "Location coordinates unavailable.");
    return;
  }

  // GeoJSON coordinates are [longitude, latitude]
  const coords = {
    longitude: Number(coordsArray[0]),
    latitude: Number(coordsArray[1])
  };

  if (
    !Number.isFinite(coords.latitude) ||
    !Number.isFinite(coords.longitude)
  ) {
    setText("manualLocationStatus", "Invalid coordinates for this location.");
    return;
  }

  const input = document.getElementById("manualLocationInput");

  if (input) {
    input.value = props.formatted || props.name || "";
  }

  selectedMapPlace =
    props.formatted ||
    props.name ||
    "Selected location";

  userCoords = coords;

  hideLocationSuggestions();

  setText("manualLocationStatus", "Selected: " + selectedMapPlace);
  setText("mapStatus", "Loading donors around selected location...");

  await loadDonors();
  updateDonorMap();

  if (map) {
    map.setView([coords.latitude, coords.longitude], 14);
    setTimeout(() => map.invalidateSize(), 250);
  }
}


// ==========================================================
// SEARCH LOCATION BUTTON (SELECTED/ENTERED LOCATION)
// ==========================================================

async function handleManualLocationSearch() {
  const input = document.getElementById("manualLocationInput");
  const button = document.getElementById("manualLocationBtn");
  const status = document.getElementById("manualLocationStatus");

  const query = input?.value.trim();

  if (!query) {
    if (status) status.textContent = "Please enter a village, town or city name.";
    input?.focus();
    return;
  }

  if (button) button.disabled = true;

  if (status) status.textContent = "Searching for location...";

  try {
    // Search Geoapify for the typed location
    const url = new URL("https://api.geoapify.com/v1/geocode/search");

    url.searchParams.set("text", query);
    url.searchParams.set("limit", "1");
    url.searchParams.set("format", "geojson");
    url.searchParams.set("apiKey", GEOAPIFY_API_KEY);

    const response = await fetch(url.toString());

    if (!response.ok) {
      throw new Error("Location search service unavailable.");
    }

    const data = await response.json();
    const feature = data.features?.[0];

    if (!feature) {
      if (status) {
        status.textContent = "Location not found. Try a different spelling.";
      }
      return;
    }

    await selectLocationSuggestionDirect(feature);

  } catch (error) {
    console.error("Manual location search error:", error);

    if (status) {
      status.textContent = error.message || "Search failed. Please try again.";
    }

  } finally {
    if (button) button.disabled = false;
  }
}

async function selectLocationSuggestionDirect(feature) {
  const props = feature.properties || {};
  const coordsArray = feature.geometry?.coordinates;

  if (!coordsArray || coordsArray.length < 2) {
    setText("manualLocationStatus", "Location coordinates unavailable.");
    return;
  }

  const coords = {
    longitude: Number(coordsArray[0]),
    latitude: Number(coordsArray[1])
  };

  if (
    !Number.isFinite(coords.latitude) ||
    !Number.isFinite(coords.longitude)
  ) {
    setText("manualLocationStatus", "Invalid location coordinates.");
    return;
  }

  userCoords = coords;

  selectedMapPlace = props.formatted || props.name || "Selected location";

  hideLocationSuggestions();

  setText("manualLocationStatus", "Selected: " + selectedMapPlace);
  setText("mapStatus", "Finding available donors nearby...");

  await loadDonors();
  updateDonorMap();

  if (map) {
    map.setView([coords.latitude, coords.longitude], 14);
    setTimeout(() => map.invalidateSize(), 250);
  }
}


// ==========================================================
// AUTOCOMPLETE KEYBOARD NAVIGATION
// ==========================================================

function handleLocationKeyboard(event) {
  const box = document.getElementById("locationSuggestions");

  if (!box || !box.classList.contains("show") || !currentSuggestions.length) {
    if (event.key === "Enter") {
      event.preventDefault();
      handleManualLocationSearch();
    }
    return;
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();

    selectedSuggestionIndex = Math.min(
      selectedSuggestionIndex + 1,
      currentSuggestions.length - 1
    );

    updateSuggestionHighlight();
  }

  if (event.key === "ArrowUp") {
    event.preventDefault();

    selectedSuggestionIndex = Math.max(
      selectedSuggestionIndex - 1,
      0
    );

    updateSuggestionHighlight();
  }

  if (event.key === "Enter") {
    event.preventDefault();

    if (selectedSuggestionIndex >= 0) {
      selectLocationSuggestion(selectedSuggestionIndex);
    } else {
      handleManualLocationSearch();
    }
  }

  if (event.key === "Escape") {
    hideLocationSuggestions();
  }
}

function updateSuggestionHighlight() {
  const items = document.querySelectorAll(".location-suggestion-item");

  items.forEach((item, index) => {
    const active = index === selectedSuggestionIndex;

    item.classList.toggle("active", active);
    item.setAttribute("aria-selected", active ? "true" : "false");
  });

  const activeItem = items[selectedSuggestionIndex];

  if (activeItem) {
    activeItem.scrollIntoView({ block: "nearest" });
  }
}


// ==========================================================
// MAP GPS BUTTON
// ==========================================================

async function handleMapLocation() {
  const button = document.getElementById("mapLocateBtn");

  if (button) button.disabled = true;

  setText("mapStatus", "Detecting your current location...");

  getUserLocation(async coords => {
    userCoords = coords;
    selectedMapPlace = "";

    const input = document.getElementById("manualLocationInput");
    if (input) input.value = "";

    hideLocationSuggestions();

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


// ==========================================================
// EMERGENCY REQUEST
// ==========================================================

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

  const button = event.submitter;
  if (button) button.disabled = true;

  const { error } = await supabaseClient
    .from("emergency_requests")
    .insert(emergency);

  if (button) button.disabled = false;

  if (error) {
    console.error("Emergency request error:", error);
    showMessage("Emergency request failed: " + error.message);
    return;
  }

  await renderEmergencyList();
  await renderStats();

  event.target.reset();

  showMessage("Emergency request submitted successfully!");
}


// ==========================================================
// EVENT LISTENERS
// ==========================================================

function setupEventListeners() {
  // Donor form
  document.getElementById("registerForm")
    ?.addEventListener("submit", handleRegistration);

  document.getElementById("locateBtn")
    ?.addEventListener("click", handleDonorLocation);
  
   const phoneInput = document.getElementById("phone");
phoneInput?.addEventListener("input", () => {
  phoneInput.value = phoneInput.value.replace(/\D/g, "").slice(0, 10);
  setText(
    "phoneError",
    phoneInput.value.length > 0 && phoneInput.value.length < 10
      ? "Enter all 10 digits."
      : ""
  );
});

  // Registration location autocomplete
  const registrationLocationInput = document.getElementById("location");
  registrationLocationInput?.addEventListener(
    "input",
    handleRegistrationLocationInput
  );
  registrationLocationInput?.addEventListener(
    "keydown",
    handleRegistrationLocationKeyboard
  );
  registrationLocationInput?.addEventListener("blur", () => {
    setTimeout(hideRegistrationSuggestions, 180);
  });

  // Blood search
  document.getElementById("searchBtn")
    ?.addEventListener("click", handleSearch);

  document.getElementById("nearMeBtn")
    ?.addEventListener("click", handleNearMe);

  // Map filters
  document.getElementById("mapBloodGroup")
    ?.addEventListener("change", updateDonorMap);

  document.getElementById("mapLocateBtn")
    ?.addEventListener("click", handleMapLocation);

  // Location autocomplete
  const locationInput = document.getElementById("manualLocationInput");

  locationInput?.addEventListener("input", handleAutocompleteInput);
  locationInput?.addEventListener("keydown", handleLocationKeyboard);

  locationInput?.addEventListener("blur", () => {
    setTimeout(hideLocationSuggestions, 180);
  });

  document.getElementById("manualLocationBtn")
    ?.addEventListener("click", handleManualLocationSearch);

  // Emergency
  document.getElementById("emergencyForm")
    ?.addEventListener("submit", handleEmergencyRequest);

  // Hide suggestions if user clicks outside the search
  document.addEventListener("click", event => {
    const mapWrapper = document.querySelector(
      ".manual-location-controls .location-search-wrapper"
    );
    const registrationWrapper = document.querySelector(
      ".registration-location-wrapper"
    );

    if (mapWrapper && !mapWrapper.contains(event.target)) {
      hideLocationSuggestions();
    }

    if (
      registrationWrapper &&
      !registrationWrapper.contains(event.target)
    ) {
      hideRegistrationSuggestions();
    }
  });
}


// ==========================================================
// INITIALIZE APP
// ==========================================================

async function initializeLifeLink() {
  addAutocompleteStyles();
  initMap();
  setupEventListeners();

  await renderStats();
  await renderEmergencyList();

  if (map) {
    setTimeout(() => map.invalidateSize(), 500);
  }

  console.log("LifeLink AI initialized successfully.");
}

document.addEventListener("DOMContentLoaded", initializeLifeLink);
