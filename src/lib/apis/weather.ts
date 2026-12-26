import type { HourlyWeatherPoint, WeatherAlert, WeatherSummary } from '@/types/waydrift';
import { formatTime12h, hhmmToMinutes, minutesToHHMM } from '@/lib/geo/routingMath';

interface OpenMeteoResponse {
  timezone?: string;
  utc_offset_seconds?: number;
  hourly?: {
    time: string[];
    temperature_2m: number[];
    apparent_temperature: number[];
    precipitation_probability: number[];
    precipitation: number[];
    weather_code: number[];
    cloud_cover: number[];
    uv_index: number[];
    wind_speed_10m: number[];
  };
  daily?: {
    time: string[];
    sunrise: string[];
    sunset: string[];
  };
}

function describeWmoCode(code: number): {
  condition: string;
  icon: HourlyWeatherPoint['icon'];
  isRainCode: boolean;
} {
  if (code === 0) return { condition: 'Clear sky', icon: 'sun-clear', isRainCode: false };
  if (code === 1) return { condition: 'Mostly clear', icon: 'sun-clear', isRainCode: false };
  if (code === 2) return { condition: 'Partly cloudy', icon: 'cloud-partly', isRainCode: false };
  if (code === 3) return { condition: 'Overcast', icon: 'cloud-partly', isRainCode: false };
  if (code === 45 || code === 48) return { condition: 'Foggy', icon: 'cloud-partly', isRainCode: false };
  if (code >= 51 && code <= 57) return { condition: 'Drizzle', icon: 'rain-alert', isRainCode: true };
  if (code >= 61 && code <= 67) return { condition: 'Rain', icon: 'rain-alert', isRainCode: true };
  if (code >= 71 && code <= 77) return { condition: 'Snow', icon: 'rain-alert', isRainCode: true };
  if (code >= 80 && code <= 82) return { condition: 'Rain showers', icon: 'rain-alert', isRainCode: true };
  if (code >= 85 && code <= 86) return { condition: 'Snow showers', icon: 'rain-alert', isRainCode: true };
  if (code >= 95) return { condition: 'Thunderstorm', icon: 'rain-alert', isRainCode: true };
  return { condition: 'Variable clouds', icon: 'cloud-partly', isRainCode: false };
}

function formatHourLabel(hour: number): string {
  if (hour === 0) return '12 am';
  if (hour === 12) return 'Noon';
  return hour > 12 ? `${hour - 12} pm` : `${hour} am`;
}

function extractHHMM(isoDateTime?: string): string | undefined {
  if (!isoDateTime) return undefined;
  const idx = isoDateTime.indexOf('T');
  if (idx === -1) return undefined;
  return isoDateTime.slice(idx + 1, idx + 6);
}

/**
 * Fetches live worldwide hourly weather, UV, rain probability, and exact sunrise/sunset
 * from Open-Meteo (100% free, no API key).
 * Never infers clear skies on failure — returns `available: false` cleanly.
 */
export async function fetchHourlyWeather(
  lat: number,
  lng: number,
  targetDate?: string
): Promise<{ weather: WeatherSummary; timezone: string; utcOffsetSeconds: number }> {
  const checkedAt = new Date().toISOString();
  const params = new URLSearchParams({
    latitude: lat.toFixed(5),
    longitude: lng.toFixed(5),
    hourly:
      'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,cloud_cover,uv_index,wind_speed_10m',
    daily: 'sunrise,sunset',
    timezone: 'auto',
    forecast_days: '7',
  });

  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Open-Meteo HTTP ${res.status}`);
    }
    const data = (await res.json()) as OpenMeteoResponse;
    const timezone = data.timezone || 'UTC';
    const utcOffsetSeconds = data.utc_offset_seconds ?? 0;

    const dailyTimes = data.daily?.time ?? [];
    const resolvedDate = targetDate || dailyTimes[0]
    if (!dailyTimes.includes(resolvedDate)) throw new Error('Date outside the available forecast')

    const dayIndex = Math.max(0, dailyTimes.indexOf(resolvedDate));
    const sunriseLocal = extractHHMM(data.daily?.sunrise?.[dayIndex]);
    const sunsetLocal = extractHHMM(data.daily?.sunset?.[dayIndex]);

    let goldenHourStart: string | undefined;
    let goldenHourEnd: string | undefined;
    let goldenStartMin = -1;
    let goldenEndMin = -1;
    if (sunsetLocal) {
      const sunsetMin = hhmmToMinutes(sunsetLocal);
      goldenStartMin = sunsetMin - 60;
      goldenEndMin = sunsetMin + 15;
      goldenHourStart = minutesToHHMM(goldenStartMin);
      goldenHourEnd = minutesToHHMM(goldenEndMin);
    }

    const hourlyData = data.hourly;
    const hourly: HourlyWeatherPoint[] = [];

    if (hourlyData?.time) {
      for (let i = 0; i < hourlyData.time.length; i++) {
        const iso = hourlyData.time[i];
        if (!iso.startsWith(resolvedDate)) continue;
        const hour = Number(iso.slice(11, 13));
        const hourMin = hour * 60;

        const precipProb = Math.round(hourlyData.precipitation_probability?.[i] ?? 0);
        const precipMm = Number((hourlyData.precipitation?.[i] ?? 0).toFixed(1));
        const weatherCode = hourlyData.weather_code?.[i] ?? 1;

        const wmo = describeWmoCode(weatherCode);
        const isRainRisk = precipProb >= 45 || precipMm >= 0.8 || wmo.isRainCode;
        const uvIndex = Number((hourlyData.uv_index?.[i] ?? 0).toFixed(1));
        const isHighUv = uvIndex >= 7.5;
        const isGoldenHour =
          goldenStartMin >= 0 &&
          hourMin >= goldenStartMin - 30 &&
          hourMin <= goldenEndMin;

        const icon: HourlyWeatherPoint['icon'] = isRainRisk
          ? 'rain-alert'
          : isGoldenHour && !wmo.isRainCode
            ? 'sunset-golden'
            : wmo.icon;

        hourly.push({
          isoTime: iso,
          hour,
          label: formatHourLabel(hour),
          temperatureC: Math.round(hourlyData.temperature_2m?.[i] ?? 24),
          apparentTemperatureC: Math.round(hourlyData.apparent_temperature?.[i] ?? 25),
          precipitationProbability: precipProb,
          precipitationMm: precipMm,
          weatherCode,
          condition: isRainRisk && !wmo.isRainCode ? 'Likely showers' : wmo.condition,
          icon,
          uvIndex,
          cloudCover: Math.round(hourlyData.cloud_cover?.[i] ?? 0),
          windSpeedKmh: Math.round(hourlyData.wind_speed_10m?.[i] ?? 0),
          isRainRisk,
          isHighUv,
          isGoldenHour,
        });
      }
    }

    const alerts = buildWeatherAlerts(hourly, sunsetLocal, goldenHourStart);

    return {
      timezone,
      utcOffsetSeconds,
      weather: {
        available: hourly.length > 0,
        checkedAt,
        source: hourly.length > 0 ? 'open-meteo' : 'unavailable',
        timezone,
        date: resolvedDate,
        sunriseLocal,
        sunsetLocal,
        goldenHourStart,
        goldenHourEnd,
        hourly,
        alerts,
      },
    };
  } catch (err) {
    const fallbackDate = targetDate || new Date().toISOString().slice(0, 10);
    return {
      timezone: 'UTC',
      utcOffsetSeconds: 0,
      weather: {
        available: false,
        checkedAt,
        source: 'unavailable',
        timezone: 'UTC',
        date: fallbackDate,
        hourly: [],
        alerts: [],
        errorMessage:
          err instanceof Error ? err.message : 'Weather service temporarily unavailable',
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildWeatherAlerts(
  hourly: HourlyWeatherPoint[],
  sunsetLocal?: string,
  goldenHourStart?: string
): WeatherAlert[] {
  const alerts: WeatherAlert[] = [];

  // Group contiguous rain risk hours
  let rainStart: number | null = null;
  let rainEnd: number | null = null;
  let maxProb = 0;

  for (const pt of hourly) {
    if (pt.isRainRisk) {
      if (rainStart === null) rainStart = pt.hour;
      rainEnd = pt.hour + 1;
      maxProb = Math.max(maxProb, pt.precipitationProbability);
    } else if (rainStart !== null && rainEnd !== null) {
      alerts.push({
        type: 'rain',
        hourStart: `${String(rainStart).padStart(2, '0')}:00`,
        hourEnd: `${String(Math.min(23, rainEnd)).padStart(2, '0')}:00`,
        severity: maxProb >= 65 ? 'warning' : 'advisory',
        message: `${maxProb}% rain chance between ${formatTime12h(`${rainStart}:00`)} and ${formatTime12h(`${Math.min(23, rainEnd)}:00`)} — schedule indoor stops here.`,
      });
      rainStart = null;
      rainEnd = null;
      maxProb = 0;
    }
  }
  if (rainStart !== null && rainEnd !== null) {
    alerts.push({
      type: 'rain',
      hourStart: `${String(rainStart).padStart(2, '0')}:00`,
      hourEnd: `${String(Math.min(23, rainEnd)).padStart(2, '0')}:00`,
      severity: maxProb >= 65 ? 'warning' : 'advisory',
      message: `${maxProb}% rain chance starting ${formatTime12h(`${rainStart}:00`)} — keep stops indoors.`,
    });
  }

  // Peak UV advisory
  const highUvHours = hourly.filter((h) => h.isHighUv);
  if (highUvHours.length > 0) {
    const first = highUvHours[0];
    const last = highUvHours[highUvHours.length - 1];
    const peak = Math.max(...highUvHours.map((h) => h.uvIndex));
    alerts.push({
      type: 'uv',
      hourStart: `${String(first.hour).padStart(2, '0')}:00`,
      hourEnd: `${String(Math.min(23, last.hour + 1)).padStart(2, '0')}:00`,
      severity: peak >= 9 ? 'warning' : 'advisory',
      message: `High UV (${peak}) around ${first.label}–${last.label} — shade or indoor venues recommended.`,
    });
  }

  if (sunsetLocal && goldenHourStart) {
    alerts.push({
      type: 'golden_hour',
      hourStart: goldenHourStart,
      hourEnd: sunsetLocal,
      severity: 'info',
      message: `Golden hour starts at ${formatTime12h(goldenHourStart)}; sunset is at ${formatTime12h(sunsetLocal)}.`,
    });
  }

  return alerts;
}

export function getWeatherForMinute(
  weather: WeatherSummary,
  minuteOfDay: number
): HourlyWeatherPoint | undefined {
  if (!weather.available || weather.hourly.length === 0) return undefined;
  const targetHour = Math.max(0, Math.min(23, Math.floor(minuteOfDay / 60)));
  return (
    weather.hourly.find((h) => h.hour === targetHour) ??
    weather.hourly.reduce((closest, curr) =>
      Math.abs(curr.hour - targetHour) < Math.abs(closest.hour - targetHour)
        ? curr
        : closest
    )
  );
}
