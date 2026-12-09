// =========================================================================
// LAYER DATABASE FIREBASE (HEMAT BANDWIDTH: SHALLOW, FILTERED & PATCH)
// =========================================================================
import {
  FIREBASE_DB_URL, isFirebaseConfigured, USERS_CACHE_KEY, USERS_CACHE_TTL_MS, state
} from './config.js';

export async function dbGet(path, options = {}) {
  if (!isFirebaseConfigured) {
    return JSON.parse(localStorage.getItem("epkl_" + path) || "{}");
  }
  const params = [];
  if (options.shallow) params.push("shallow=true");
  if (options.orderBy) params.push(`orderBy=${encodeURIComponent(JSON.stringify(options.orderBy))}`);
  if (options.equalTo !== undefined) params.push(`equalTo=${encodeURIComponent(JSON.stringify(options.equalTo))}`);
  if (options.limitToLast) params.push(`limitToLast=${options.limitToLast}`);

  const queryStr = params.length ? `?${params.join("&")}` : "";
  const url = `${FIREBASE_DB_URL}/${path}.json${queryStr}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) || {};
}

export async function dbGetLimited(path, limit = 150) {
  try {
    return await dbGet(path, { orderBy: "$key", limitToLast: limit });
  } catch (e) {
    try {
      return await dbGet(path);
    } catch (_) {
      return {};
    }
  }
}

export async function dbGetEqualTo(path, field, value) {
  try {
    return await dbGet(path, { orderBy: field, equalTo: value });
  } catch (e) {
    try {
      const fallbackAll = await dbGet(path);
      const filtered = {};
      const targetNorm = String(value || "").trim().toLowerCase();
      for (const [k, v] of Object.entries(fallbackAll)) {
        if (v && v[field] !== undefined) {
          const valNorm = String(v[field] || "").trim().toLowerCase();
          if (valNorm === targetNorm) filtered[k] = v;
        }
      }
      return filtered;
    } catch (_) {
      return {};
    }
  }
}

// Ambil satu record user spesifik (~300 byte) tanpa download seluruh tabel users
export async function dbGetSingleUser(role, id) {
  const key = `${role}_${id}`;
  if (state.dbCache.users && state.dbCache.users[key]) {
    return state.dbCache.users[key];
  }
  try {
    const user = await dbGet(`users/${key}`);
    if (user && user.id) {
      state.dbCache.users[key] = user;
      return user;
    }
  } catch (_) {}
  return null;
}

export async function dbPut(path, data) {
  if (isFirebaseConfigured) {
    await fetch(`${FIREBASE_DB_URL}/${path}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
  } else {
    const parts = path.split("/");
    if (parts.length === 1) {
      localStorage.setItem("epkl_" + parts[0], JSON.stringify(data));
    } else {
      const root = JSON.parse(localStorage.getItem("epkl_" + parts[0]) || "{}");
      root[parts[1]] = data;
      localStorage.setItem("epkl_" + parts[0], JSON.stringify(root));
    }
  }
}

// PATCH parsial: hanya mengirim field yang berubah tanpa upload ulang foto base64!
export async function dbPatch(path, data) {
  if (isFirebaseConfigured) {
    await fetch(`${FIREBASE_DB_URL}/${path}.json`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
  } else {
    const parts = path.split("/");
    if (parts.length === 1) {
      const root = JSON.parse(localStorage.getItem("epkl_" + parts[0]) || "{}");
      Object.assign(root, data);
      localStorage.setItem("epkl_" + parts[0], JSON.stringify(root));
    } else {
      const root = JSON.parse(localStorage.getItem("epkl_" + parts[0]) || "{}");
      root[parts[1]] = Object.assign(root[parts[1]] || {}, data);
      localStorage.setItem("epkl_" + parts[0], JSON.stringify(root));
    }
  }
}

export async function dbDelete(path) {
  if (isFirebaseConfigured) {
    await fetch(`${FIREBASE_DB_URL}/${path}.json`, { method: "DELETE" });
  } else {
    const parts = path.split("/");
    if (parts.length === 1) {
      localStorage.removeItem("epkl_" + parts[0]);
    } else {
      const root = JSON.parse(localStorage.getItem("epkl_" + parts[0]) || "{}");
      delete root[parts[1]];
      localStorage.setItem("epkl_" + parts[0], JSON.stringify(root));
    }
  }
}

export async function getCachedUsers(forceRefresh = false) {
  try {
    const raw = localStorage.getItem(USERS_CACHE_KEY);
    if (raw && !forceRefresh) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.data && (Date.now() - (parsed.ts || 0)) < USERS_CACHE_TTL_MS) {
        state.dbCache.users = parsed.data;
        return parsed.data;
      }
    }
  } catch (e) {}
  let freshUsers = {};
  try {
    freshUsers = await dbGet("users");
  } catch (_) {
    freshUsers = {};
  }
  state.dbCache.users = freshUsers;
  try {
    localStorage.setItem(USERS_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: freshUsers }));
  } catch (e) {}
  return freshUsers;
}

export function invalidateUsersCache() {
  localStorage.removeItem(USERS_CACHE_KEY);
}

export async function updateMyPresence(isOnline, force = false) {
  if (!state.currentUser) return;
  const now = Date.now();
  // Throttle heartbeat menjadi 3 menit sekali (hemat write & bandwidth)
  if (!force && isOnline && (now - state.lastPresenceUpdateTs) < 180000) return;
  state.lastPresenceUpdateTs = now;

  const key = `${state.currentUser.role}_${state.currentUser.id}`;
  await dbPut(`presence/${key}`, {
    online: isOnline,
    lastSeen: now,
    name: state.currentUser.name,
    role: state.currentUser.role
  });
}

export function isUserOnline(role, id) {
  const p = state.dbCache.presence[`${role}_${id}`];
  if (!p || !p.online) return false;
  return (Date.now() - (p.lastSeen || 0)) < 300000;
}

// Ambil grades & reportsMeta hanya untuk siswa bimbingan (tidak unduh se-sekolah!)
export async function fetchScopedGradesAndReports(siswaIds) {
  if (!siswaIds || siswaIds.length === 0) return { grades: {}, reportsMeta: {} };
  const grades = {};
  const reportsMeta = {};
  await Promise.all(siswaIds.map(async (sid) => {
    const [g, r] = await Promise.all([
      dbGet(`grades/${sid}`).catch(() => ({})),
      dbGet(`reportsMeta/${sid}`).catch(() => ({}))
    ]);
    if (g && Object.keys(g).length > 0) grades[sid] = g;
    if (r && r.fileName) reportsMeta[sid] = r;
  }));
  return { grades, reportsMeta };
}
