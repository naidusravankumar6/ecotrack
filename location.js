
"use strict";

const $ = (id) => document.getElementById(id);

const form = $("ecoSearchForm");
const input = $("locationInput");
const message = $("locationMessage");
const details = $("locationDetails");
const searchBtn = $("searchLocationBtn");
const locationBtn = $("currentLocationBtn");

let requestId = 0;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await searchCity();
});

async function fetchJSON(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`API error: ${response.status}`);
  }

  return response.json();
}

async function searchCity() {
  const query = input.value.trim();

  if (query.length < 2) {
    showMessage("Enter a valid city name.", "error");
    return;
  }

  const id = ++requestId;
  setLoading(true);
  showMessage("Searching for location...");

  try {
    const url = new URL(
      "https://geocoding-api.open-meteo.com/v1/search"
    );

    url.search = new URLSearchParams({
      name: query,
      count: "10",
      language: "en",
      format: "json"
    });

    const result = await fetchJSON(url);

    if (id !== requestId) return;

    if (!result.results?.length) {
      showMessage(
        "Location not found. Include the state and country.",
        "error"
      );
      return;
    }

    // Prefer an unambiguous city. If there are multiple matches,
    // ask the user to refine the search instead of guessing.
    if (result.results.length > 1) {
      showMessage(
        "Multiple locations found. Enter the city, state and country, " +
        "for example: Hyderabad, Telangana, India.",
        "error"
      );
      return;
    }

    const place = result.results[0];

    await loadData(
      place.latitude,
      place.longitude,
      [place.name, place.admin1, place.country]
        .filter(Boolean)
        .filter((v, i, a) => a.indexOf(v) === i)
        .join(", "),
      id
    );
  } catch (error) {
    if (id === requestId) {
      console.error(error);
      showMessage("Unable to search. Check your internet connection.", "error");
    }
  } finally {
    if (id === requestId) setLoading(false);
  }
}

locationBtn.addEventListener("click", () => {
  if (!navigator.geolocation) {
    showMessage("Geolocation is not supported by this browser.", "error");
    return;
  }

  const id = ++requestId;
  setLoading(true);
  showMessage("Getting your device location...");

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      if (id !== requestId) return;

      try {
        await loadData(
          position.coords.latitude,
          position.coords.longitude,
          "Your Current Location",
          id
        );
      } finally {
        if (id === requestId) setLoading(false);
      }
    },
    (error) => {
      if (id !== requestId) return;

      showMessage(
        error.code === 1
          ? "Location permission denied. Search for a city instead."
          : "Could not obtain your location. Please try again.",
        "error"
      );
      setLoading(false);
    },
    {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 60000
    }
  );
});

async function loadData(latitude, longitude, name, id) {
  setLoading(true);
  details.hidden = true;
  showMessage("Fetching environmental data...");

  const weatherUrl = new URL(
    "https://api.open-meteo.com/v1/forecast"
  );

  weatherUrl.search = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: [
      "temperature_2m",
      "relative_humidity_2m",
      "apparent_temperature",
      "wind_speed_10m"
    ].join(","),
    temperature_unit: "celsius",
    wind_speed_unit: "kmh",
    timezone: "auto"
  });

  const airUrl = new URL(
    "https://air-quality-api.open-meteo.com/v1/air-quality"
  );

  airUrl.search = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: "us_aqi,pm2_5,pm10",
    timezone: "auto"
  });

  try {
    const [weatherResult, airResult] = await Promise.allSettled([
      fetchJSON(weatherUrl),
      fetchJSON(airUrl)
    ]);

    if (id !== requestId) return;

    const weather =
      weatherResult.status === "fulfilled"
        ? weatherResult.value
        : null;

    const air =
      airResult.status === "fulfilled"
        ? airResult.value
        : null;

    if (!weather?.current && !air?.current) {
      throw new Error("Environmental APIs unavailable");
    }

    renderData(latitude, longitude, name, weather, air);

    showMessage(
      weather?.current && air?.current
        ? "Data loaded. Check the model timestamps below."
        : "Only some environmental data is currently available.",
      "success"
    );
  } catch (error) {
    if (id === requestId) {
      console.error(error);
      showMessage("Environmental data unavailable. Try again.", "error");
    }
  } finally {
    if (id === requestId) setLoading(false);
  }
}

function renderData(latitude, longitude, name, weather, air) {
  const w = weather?.current;
  const a = air?.current;

  $("locationName").textContent = name;

  $("locationCoordinates").textContent =
    `Latitude: ${latitude.toFixed(5)} | ` +
    `Longitude: ${longitude.toFixed(5)}`;

  $("locationTemperature").textContent =
    value(w?.temperature_2m, "°C");

  $("locationHumidity").textContent =
    value(w?.relative_humidity_2m, "%", 0);

  $("locationFeelsLike").textContent =
    value(w?.apparent_temperature, "°C");

  $("locationWind").textContent =
    value(w?.wind_speed_10m, "km/h");

  $("locationAQI").textContent =
    value(a?.us_aqi, "", 0);

  $("locationPM25").textContent =
    value(a?.pm2_5);

  $("locationPM10").textContent =
    value(a?.pm10);

  $("aqiDescription").textContent =
    Number.isFinite(a?.us_aqi)
      ? `US AQI · ${aqiCategory(a.us_aqi)}`
      : "US AQI · Unavailable";

  // Create timestamp labels if they do not already exist.
  let weatherTime = $("weatherUpdated");
  if (!weatherTime) {
    weatherTime = document.createElement("p");
    weatherTime.id = "weatherUpdated";
    weatherTime.className = "updated-time";
    $("locationDetails").appendChild(weatherTime);
  }

  let airTime = $("airUpdated");
  if (!airTime) {
    airTime = document.createElement("p");
    airTime.id = "airUpdated";
    airTime.className = "updated-time";
    $("locationDetails").appendChild(airTime);
  }

  weatherTime.textContent =
    `Weather model time: ${w?.time || "Unavailable"}` +
    (weather?.timezone ? ` (${weather.timezone})` : "");

  airTime.textContent =
    `Air-quality model time: ${a?.time || "Unavailable"}` +
    (air?.timezone ? ` (${air.timezone})` : "");

  $("locationEcoTip").textContent = getTip(w, a);
  details.hidden = false;
}

function value(number, unit = "", decimals = 1) {
  if (
    number === null ||
    number === undefined ||
    !Number.isFinite(number)
  ) {
    return "Unavailable";
  }

  const formatted = number.toFixed(decimals);
  return unit ? `${formatted} ${unit}` : formatted;
}

function aqiCategory(aqi) {
  if (aqi <= 50) return "Good";
  if (aqi <= 100) return "Moderate";
  if (aqi <= 150) return "Unhealthy for sensitive groups";
  if (aqi <= 200) return "Unhealthy";
  if (aqi <= 300) return "Very unhealthy";
  return "Hazardous";
}

function getTip(weather, air) {
  const aqi = air?.us_aqi;
  const pm25 = air?.pm2_5;
  const temp = weather?.temperature_2m;

  if (Number.isFinite(aqi) && aqi > 150) {
    return "The model indicates unhealthy air. Consider reducing strenuous outdoor activity.";
  }

  if (Number.isFinite(pm25) && pm25 > 35.4) {
    return "The model indicates elevated PM2.5. Avoid burning waste and limit pollution where possible.";
  }

  if (Number.isFinite(temp) && temp >= 35) {
    return "It is very hot. Drink water, seek shade and avoid strenuous activity during the hottest hours.";
  }

  if (Number.isFinite(aqi) && aqi <= 50) {
    return "The model indicates good air quality. Walk or cycle for short journeys when safe.";
  }

  return "Save electricity and water, reduce single-use plastics, and choose cleaner transport where practical.";
}

function showMessage(text, type = "") {
  message.textContent = text;
  message.className = "status-message";

  if (type) message.classList.add(type);
}

function setLoading(loading) {
  searchBtn.disabled = loading;
  locationBtn.disabled = loading;

  searchBtn.textContent =
    loading ? "Loading..." : "Search Location";

  locationBtn.textContent =
    loading ? "Please wait..." : "📍 Use My Location";
}
