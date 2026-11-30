
/* ==========================================
   LIFELINK AI - MAIN SCRIPT
   ========================================== */

// 1. CONFIGURATION
const SUPABASE_URL = "https://ynxfzuoittojnsynoihe.supabase.co";
const SUPABASE_KEY = "sb_publishable_y1JiwGQ8_Q_2uh9uiyV8OQ_5IEUBzUx";
const GEOAPIFY_API_KEY = "eeb20a42d82a430da9bba499d20aebfd";

const MAX_DISTANCE_KM = 200;

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);

/* ---------- GLOBAL VARIABLES ---------- */

let donors = [];
let emergencies = [];
let map = null;
let donorMarkers = [];
let selectedRegistrationPlace = null;
let selectedMapPlace = null;
let userLatitude = null;
let userLongitude = null;

const $ = (id) => document.getElementById(id);


/* ==========================================
   HELPER FUNCTIONS
   ========================================== */

function showStatus(elementId, message, type = "info") {
  const element = $(elementId);
  if (!element) return;

  element.textContent = message;
  element.className = `status-message ${type}`;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) *
    Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) ** 2;

  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}


/* ==========================================
   GEOAPIFY LOCATION FUNCTIONS
   ========================================== */

async function getLocationSuggestions(query) {
  if (!query || query.trim().length < 2) return [];

  const url = new URL(
    "https://api.geoapify.com/v1/geocode/autocomplete"
  );

  url.searchParams.set("text", query);
  url.searchParams.set("limit", "7");
  url.searchParams.set("format", "json");
  url.searchParams.set("apiKey", GEOAPIFY_API_KEY);

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Location search failed");
  }

  const data = await response.json();
  return data.results || [];
}

async function reverseGeocode(lat, lon) {
  const url = new URL(
    "https://api.geoapify.com/v1/geocode/reverse"
  );

  url.searchParams.set("lat", lat);
  url.searchParams.set("lon", lon);
  url.searchParams.set("format", "json");
  url.searchParams.set("apiKey", GEOAPIFY_API_KEY);

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Unable to find location name");
  }

  const data = await response.json();
  return data.results?.[0] || null;
}

function getPlaceName(place) {
  return (
    place.formatted ||
    place.address_line1 ||
    place.name ||
    place.city ||
    place.state ||
    ""
  );
}


/* ==========================================
   REGISTRATION LOCATION AUTOCOMPLETE
   ========================================== */

let registrationSearchTimer = null;

function showRegistrationSuggestions(results) {
  const container = $("registrationLocationSuggestions");
  if (!container) return;

  container.innerHTML = "";

  if (!results.length) {
    container.style.display = "none";
    return;
  }

  results.forEach(place => {
    const item = document.createElement("div");
    item.className = "location-suggestion";
    item.textContent = getPlaceName(place);

    item.addEventListener("click", () => {
      selectRegistrationPlace(place);
    });

    container.appendChild(item);
  });

  container.style.display = "block";
}

function selectRegistrationPlace(place) {
  const locationInput = $("location");

  if (!locationInput) return;

  const lat = Number(place.lat);
  const lon = Number(place.lon);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

  selectedRegistrationPlace = place;

  locationInput.value = getPlaceName(place);

  if ($("latitude")) $("latitude").value = lat;
  if ($("longitude")) $("longitude").value = lon;

  const container = $("registrationLocationSuggestions");
  if (container) {
    container.innerHTML = "";
    container.style.display = "none";
  }

  showStatus(
    "locationStatus",
    "Location selected successfully.",
    "success"
  );
}

async function handleRegistrationLocationInput() {
  const input = $("location");
  if (!input) return;

  selectedRegistrationPlace = null;

  if ($("latitude")) $("latitude").value = "";
  if ($("longitude")) $("longitude").value = "";

  clearTimeout(registrationSearchTimer);

  const query = input.value.trim();

  if (query.length < 2) {
    showRegistrationSuggestions([]);
    return;
  }

  registrationSearchTimer = setTimeout(async () => {
    try {
      const results = await getLocationSuggestions(query);
      showRegistrationSuggestions(results);
    } catch (error) {
      console.error("Registration autocomplete:", error);
      showRegistrationSuggestions([]);
    }
  }, 350);
}


/* ==========================================
   GPS LOCATION
   ========================================== */

function getUserLocation(callback, statusElement = "locationStatus") {
  if (!navigator.geolocation) {
    showStatus(
      statusElement,
      "Your browser does not support GPS location.",
      "error"
    );
    return;
  }

  showStatus(statusElement, "Detecting your location...", "info");

  navigator.geolocation.getCurrentPosition(
    async position => {
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;

      userLatitude = lat;
      userLongitude = lon;

      try {
        const place = await reverseGeocode(lat, lon);
        const locationName = place ? getPlaceName(place) : "";

        if (callback) {
          callback(lat, lon, locationName);
        }

        showStatus(
          statusElement,
          locationName
            ? `Location detected: ${locationName}`
            : "GPS location detected.",
          "success"
        );
      } catch (error) {
        console.error(error);

        if (callback) callback(lat, lon, "");

        showStatus(
          statusElement,
          "GPS detected. Could not get location name.",
          "info"
        );
      }
    },
    error => {
      let message = "Unable to detect location.";

      if (error.code === 1) {
        message = "Please allow location permission in your browser.";
      } else if (error.code === 2) {
        message = "Location information is unavailable.";
      } else if (error.code === 3) {
        message = "Location request timed out. Please try again.";
      }

      showStatus(statusElement, message, "error");
    },
    {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0
    }
  );
}

function handleRegistrationGPS() {
  const button = $("locateBtn");
  if (button) button.disabled = true;

  getUserLocation((lat, lon, locationName) => {
    if ($("latitude")) $("latitude").value = lat;
    if ($("longitude")) $("longitude").value = lon;

    if (locationName && $("location")) {
      $("location").value = locationName;
    }

    selectedRegistrationPlace = {
      lat,
      lon,
      formatted: locationName
    };

    if (button) button.disabled = false;
  });

  // Re-enable if GPS fails or times out.
  setTimeout(() => {
    if (button) button.disabled = false;
  }, 16000);
}


/* ==========================================
   SUPABASE - LOAD DATA
   ========================================== */

async function loadDonors() {
  const { data, error } = await supabaseClient
    .from("donors")
    .select("*")
    .eq("available", true);

  if (error) {
    console.error("Donor loading error:", error);
    return;
  }

  donors = data || [];

  renderStats();
  renderDonorMarkers();
}

async function loadEmergencies() {
  const { data, error } = await supabaseClient
    .from("emergency_requests")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Emergency loading error:", error);
    return;
  }

  emergencies = data || [];
  renderEmergencyList();
}


/* ==========================================
   DASHBOARD STATISTICS
   ========================================== */

function renderStats() {
  const totalDonors = $("totalDonors");
  const availableDonors = $("availableDonors");
  const totalEmergencies = $("totalEmergencies");

  if (totalDonors) {
    totalDonors.textContent = donors.length;
  }

  if (availableDonors) {
    availableDonors.textContent =
      donors.filter(donor => donor.available).length;
  }

  if (totalEmergencies) {
    totalEmergencies.textContent = emergencies.length;
  }
}


/* ==========================================
   DONOR REGISTRATION
   ========================================== */

async function handleRegistration(event) {
  event.preventDefault();

  const name = $("name")?.value.trim();
  const phone = $("phone")?.value.trim();
  const bloodGroup = $("bloodGroup")?.value;
  const location = $("location")?.value.trim();

  const latitude = parseFloat($("latitude")?.value);
  const longitude = parseFloat($("longitude")?.value);

  const available = $("availability")
    ? $("availability").value === "available" ||
      $("availability").checked === true
    : true;

  const lastDonationDays = Number(
    $("lastDonationDays")?.value || 0
  );

  if (!name || !phone || !bloodGroup || !location) {
    alert("Please fill all required fields.");
    return;
  }

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    alert("Please select a location from suggestions or use Detect My Location.");
    return;
  }

  const button = $("registerForm")?.querySelector(
    'button[type="submit"]'
  );

  if (button) button.disabled = true;

  const lastDonationDate = lastDonationDays > 0
    ? new Date(
        Date.now() - lastDonationDays * 86400000
      ).toISOString().split("T")[0]
    : null;

  const donorData = {
    full_name: name,
    phone,
    blood_group: bloodGroup,
    city: location,
    area: null,
    latitude,
    longitude,
    available,
    last_donation_date: lastDonationDate
  };

  const { error } = await supabaseClient
    .from("donors")
    .insert([donorData]);

  if (button) button.disabled = false;

  if (error) {
    console.error("Registration error:", error);
    alert("Registration failed: " + error.message);
    return;
  }

  alert("Donor registered successfully!");

  $("registerForm").reset();

  if ($("latitude")) $("latitude").value = "";
  if ($("longitude")) $("longitude").value = "";

  selectedRegistrationPlace = null;

  await loadDonors();
}


/* ==========================================
   DONOR SEARCH
   ========================================== */

async function searchDonors() {
  const bloodGroup = $("searchBlood")?.value || "";
  const location = $("searchLocation")?.value.trim().toLowerCase() || "";

  let filtered = donors.filter(donor => donor.available);

  if (bloodGroup && bloodGroup !== "all") {
    filtered = filtered.filter(
      donor => donor.blood_group === bloodGroup
    );
  }

  if (location) {
    filtered = filtered.filter(donor =>
      String(donor.city || "").toLowerCase().includes(location) ||
      String(donor.area || "").toLowerCase().includes(location)
    );
  }

  renderSearchResults(filtered);
}

function renderSearchResults(results) {
  const container = $("result");
  if (!container) return;

  container.innerHTML = "";

  if (!results.length) {
    container.innerHTML = "<p>No matching donors found.</p>";
    return;
  }

  results.forEach(donor => {
    const card = document.createElement("div");
    card.className = "donor-card";

    card.innerHTML = `
      <h3>${escapeHTML(donor.full_name)}</h3>
      <p><strong>Blood Group:</strong> ${escapeHTML(donor.blood_group)}</p>
      <p><strong>Location:</strong> ${escapeHTML(donor.city || donor.area || "Not provided")}</p>
      <p><strong>Phone:</strong> ${escapeHTML(donor.phone || "Not provided")}</p>
    `;

    container.appendChild(card);
  });
}


/* ==========================================
   LEAFLET MAP
   ========================================== */

function initMap() {
  const mapElement = $("map");
  if (!mapElement || typeof L === "undefined") return;

  if (map) {
    map.remove();
    map = null;
  }

  map = L.map("map").setView([17.6868, 83.2185], 10);

  L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }
  ).addTo(map);

  setTimeout(() => map.invalidateSize(), 300);
}

function clearDonorMarkers() {
  donorMarkers.forEach(marker => map.removeLayer(marker));
  donorMarkers = [];
}

function renderDonorMarkers() {
  if (!map) return;

  clearDonorMarkers();

  donors.forEach(donor => {
    const lat = Number(donor.latitude);
    const lon = Number(donor.longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    const marker = L.marker([lat, lon]).addTo(map);

    marker.bindPopup(`
      <strong>${escapeHTML(donor.full_name)}</strong><br>
      Blood Group: ${escapeHTML(donor.blood_group)}<br>
      Location: ${escapeHTML(donor.city || donor.area || "")}<br>
      Phone: ${escapeHTML(donor.phone || "")}
    `);

    donorMarkers.push(marker);
  });
}


/* ==========================================
   NEAREST DONOR SEARCH
   ========================================== */

function findNearbyDonors(lat, lon, bloodGroup = "") {
  return donors
    .filter(donor => {
      if (!donor.available) return false;

      if (bloodGroup && bloodGroup !== "all" &&
          donor.blood_group !== bloodGroup) {
        return false;
      }

      const donorLat = Number(donor.latitude);
      const donorLon = Number(donor.longitude);

      if (!Number.isFinite(donorLat) || !Number.isFinite(donorLon)) {
        return false;
      }

      const distance = calculateDistance(
        lat,
        lon,
        donorLat,
        donorLon
      );

      return distance <= MAX_DISTANCE_KM;
    })
    .map(donor => ({
      ...donor,
      distance: calculateDistance(
        lat,
        lon,
        Number(donor.latitude),
        Number(donor.longitude)
      )
    }))
    .sort((a, b) => a.distance - b.distance);
}

function showNearbyDonors(lat, lon) {
  const bloodGroup = $("mapBloodGroup")?.value || "";
  const nearby = findNearbyDonors(lat, lon, bloodGroup);

  const container = $("nearbyDonorList");
  if (!container) return;

  container.innerHTML = "";

  if (!nearby.length) {
    container.innerHTML = "<p>No donors found within 200 km.</p>";
    showStatus("mapStatus", "No nearby donors found.", "info");
    return;
  }

  nearby.forEach(donor => {
    const item = document.createElement("div");
    item.className = "donor-card";

    item.innerHTML = `
      <h3>${escapeHTML(donor.full_name)}</h3>
      <p>Blood Group: ${escapeHTML(donor.blood_group)}</p>
      <p>Location: ${escapeHTML(donor.city || donor.area || "")}</p>
      <p>Distance: ${donor.distance.toFixed(1)} km</p>
      <p>Phone: ${escapeHTML(donor.phone || "")}</p>
    `;

    container.appendChild(item);
  });

  showStatus(
    "mapStatus",
    `${nearby.length} nearby donors found.`,
    "success"
  );
}

function handleMapGPS() {
  getUserLocation((lat, lon) => {
    if (map) {
      map.setView([lat, lon], 13);
      L.marker([lat, lon])
        .addTo(map)
        .bindPopup("Your Location")
        .openPopup();
    }

    showNearbyDonors(lat, lon);
  }, "mapStatus");
}


/* ==========================================
   MAP LOCATION AUTOCOMPLETE
   ========================================== */

let mapSearchTimer = null;

function showMapSuggestions(results) {
  const container = $("locationSuggestions");
  if (!container) return;

  container.innerHTML = "";

  if (!results.length) {
    container.style.display = "none";
    return;
  }

  results.forEach(place => {
    const item = document.createElement("div");
    item.className = "location-suggestion";
    item.textContent = getPlaceName(place);

    item.addEventListener("click", () => {
      selectMapPlace(place);
    });

    container.appendChild(item);
  });

  container.style.display = "block";
}

function selectMapPlace(place) {
  const input = $("manualLocationInput");
  if (!input) return;

  const lat = Number(place.lat);
  const lon = Number(place.lon);

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

  selectedMapPlace = place;
  input.value = getPlaceName(place);

  const container = $("locationSuggestions");
  if (container) {
    container.innerHTML = "";
    container.style.display = "none";
  }

  if (map) {
    map.setView([lat, lon], 13);

    L.marker([lat, lon])
      .addTo(map)
      .bindPopup(getPlaceName(place))
      .openPopup();
  }

  showNearbyDonors(lat, lon);

  showStatus(
    "manualLocationStatus",
    "Location selected successfully.",
    "success"
  );
}

async function handleMapLocationInput() {
  const input = $("manualLocationInput");
  if (!input) return;

  selectedMapPlace = null;
  clearTimeout(mapSearchTimer);

  const query = input.value.trim();

  if (query.length < 2) {
    showMapSuggestions([]);
    return;
  }

  mapSearchTimer = setTimeout(async () => {
    try {
      const results = await getLocationSuggestions(query);
      showMapSuggestions(results);
    } catch (error) {
      console.error("Map autocomplete:", error);
      showMapSuggestions([]);
    }
  }, 350);
}

function searchMapLocation() {
  if (selectedMapPlace) {
    selectMapPlace(selectedMapPlace);
    return;
  }

  const input = $("manualLocationInput");
  if (!input || !input.value.trim()) {
    showStatus("manualLocationStatus", "Enter a location first.", "error");
    return;
  }

  showStatus(
    "manualLocationStatus",
    "Please select a location from the suggestions.",
    "info"
  );
}


/* ==========================================
   EMERGENCY REQUESTS
   ========================================== */

async function handleEmergencyRequest(event) {
  event.preventDefault();

  const patientName = $("requesterName")?.value.trim();
  const bloodGroup = $("requestBloodGroup")?.value;
  const location = $("requestLocation")?.value.trim();
  const notes = $("requestNotes")?.value.trim() || "";

  if (!patientName || !bloodGroup || !location) {
    alert("Please fill all required emergency details.");
    return;
  }

  const emergencyData = {
    patient_name: patientName,
    blood_group: bloodGroup,
    location,
    notes
  };

  const { error } = await supabaseClient
    .from("emergency_requests")
    .insert([emergencyData]);

  if (error) {
    console.error("Emergency request error:", error);
    alert("Request failed: " + error.message);
    return;
  }

  alert("Emergency request submitted successfully!");

  $("emergencyForm").reset();

  await loadEmergencies();
}

function renderEmergencyList() {
  const container = $("emergencyList");
  if (!container) return;

  container.innerHTML = "";

  if (!emergencies.length) {
    container.innerHTML = "<p>No emergency requests currently.</p>";
    return;
  }

  emergencies.forEach(request => {
    const item = document.createElement("div");
    item.className = "emergency-card";

    item.innerHTML = `
      <h3>${escapeHTML(request.patient_name)}</h3>
      <p>Blood Group: ${escapeHTML(request.blood_group)}</p>
      <p>Location: ${escapeHTML(request.location)}</p>
      <p>${escapeHTML(request.notes || "")}</p>
    `;

    container.appendChild(item);
  });
}


/* ==========================================
   EVENT LISTENERS
   ========================================== */

function setupEventListeners() {

  // Registration form
  $("registerForm")?.addEventListener(
    "submit",
    handleRegistration
  );

  $("locateBtn")?.addEventListener(
    "click",
    handleRegistrationGPS
  );

  $("location")?.addEventListener(
    "input",
    handleRegistrationLocationInput
  );

  // Donor search
  $("searchBtn")?.addEventListener(
    "click",
    searchDonors
  );

  $("searchLocation")?.addEventListener(
    "keydown",
    event => {
      if (event.key === "Enter") {
        event.preventDefault();
        searchDonors();
      }
    }
  );

  // Map GPS
  $("nearMeBtn")?.addEventListener(
    "click",
    handleMapGPS
  );

  $("mapLocateBtn")?.addEventListener(
    "click",
    handleMapGPS
  );

  // Map autocomplete
  $("manualLocationInput")?.addEventListener(
    "input",
    handleMapLocationInput
  );

  $("manualLocationBtn")?.addEventListener(
    "click",
    searchMapLocation
  );

  $("manualLocationInput")?.addEventListener(
    "keydown",
    event => {
      if (event.key === "Enter") {
        event.preventDefault();
        searchMapLocation();
      }
    }
  );

  $("mapBloodGroup")?.addEventListener(
    "change",
    () => {
      if (selectedMapPlace) {
        const lat = Number(selectedMapPlace.lat);
        const lon = Number(selectedMapPlace.lon);
        showNearbyDonors(lat, lon);
      }
    }
  );

  // Emergency form
  $("emergencyForm")?.addEventListener(
    "submit",
    handleEmergencyRequest
  );

  // Close autocomplete when clicking outside
  document.addEventListener("click", event => {
    if (
      !$("location")?.contains(event.target) &&
      !$("registrationLocationSuggestions")?.contains(event.target)
    ) {
      if ($("registrationLocationSuggestions")) {
        $("registrationLocationSuggestions").style.display = "none";
      }
    }

    if (
      !$("manualLocationInput")?.contains(event.target) &&
      !$("locationSuggestions")?.contains(event.target)
    ) {
      if ($("locationSuggestions")) {
        $("locationSuggestions").style.display = "none";
      }
    }
  });
}


/* ==========================================
   INITIALIZE LIFELINK AI
   ========================================== */

async function initializeLifeLink() {
  try {
    initMap();
    setupEventListeners();

    await Promise.all([
      loadDonors(),
      loadEmergencies()
    ]);

    console.log("LifeLink AI initialized successfully.");
  } catch (error) {
    console.error("LifeLink initialization error:", error);
  }
}

document.addEventListener(
  "DOMContentLoaded",
  initializeLifeLink
);
