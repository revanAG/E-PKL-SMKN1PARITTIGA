// =========================================================================
// AUTENTIKASI, SESSION PERSISTENCE & MANAJEMEN PROFIL
// =========================================================================
import {
  DAFTAR_KELAS_PKL, SESSION_STORAGE_KEY, SESSION_DURATION_MS, MAX_GURU_CHANGES, state
} from './config.js';
import {
  dbPut, dbGetSingleUser, getCachedUsers, invalidateUsersCache, updateMyPresence
} from './firebase.js';
import { showPopupAlert } from './utils.js';

export function saveUserSession(userObj) {
  if (!userObj) return;
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
    id: userObj.id,
    role: userObj.role,
    name: userObj.name,
    expiresAt: Date.now() + SESSION_DURATION_MS
  }));
}

export function clearUserSession() {
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

export function getSavedSession() {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed.id || !parsed.role || Date.now() > (parsed.expiresAt || 0)) {
      clearUserSession();
      return null;
    }
    return parsed;
  } catch (e) {
    clearUserSession();
    return null;
  }
}

export function populateAllKelasDropdowns() {
  const optionsHtml = DAFTAR_KELAS_PKL.map(k => `<option value="${k}">${k}</option>`).join("");
  ["regKelas", "profKelas", "admEditKelas"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = optionsHtml;
  });

  const filterHtml = `<option value="all">Semua Kelas</option>` + optionsHtml;
  ["adminRekapKelasFilter", "adminAbsenKelasFilter", "adminJurnalKelasFilter"].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      const prev = el.value || "all";
      el.innerHTML = filterHtml;
      el.value = prev;
    }
  });
}

export function getPimpinanByTempat(tempatName) {
  if (!tempatName) return "";
  const users = Object.values(state.dbCache.users || {}).filter(Boolean);
  const dudikaMatch = users.find(u => u.role === "dudika" && u.tempat === tempatName && u.pimpinan);
  if (dudikaMatch) return dudikaMatch.pimpinan;
  const siswaMatch = users.find(u => u.role === "siswa" && u.tempat === tempatName && u.pimpinanDudika);
  return siswaMatch ? siswaMatch.pimpinanDudika : "";
}

export function getPembimbingDudikaByTempat(tempatName) {
  if (!tempatName) return "";
  const users = Object.values(state.dbCache.users || {}).filter(Boolean);
  const dudikaMatches = users.filter(u => u.role === "dudika" && u.tempat === tempatName && u.name);
  if (dudikaMatches.length > 0) {
    return [...new Set(dudikaMatches.map(u => u.name.trim()))].join(", ");
  }
  const siswaMatch = users.find(u => u.role === "siswa" && u.tempat === tempatName && u.pembimbingDudika);
  return siswaMatch ? siswaMatch.pembimbingDudika : "";
}

export function getAvailableTempatNames() {
  const dbUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  return [...new Set(dbUsers.filter(u => (u.role === "dudika" || u.role === "siswa") && u.tempat).map(u => u.tempat.trim()))].sort();
}

export function refreshDynamicDropdowns() {
  const tInput = document.getElementById("regTempatSelect");
  const tDatalist = document.getElementById("regTempatDatalist");
  const gSelect = document.getElementById("regGuruSelect");
  const admGuruSelect = document.getElementById("admEditGuru");
  const profGuruSelect = document.getElementById("profGuruSelect");

  const dbUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const guruNames = [...new Set(dbUsers.filter(u => u.role === "guru" && u.name).map(u => u.name))].sort();
  const tempatNames = getAvailableTempatNames();

  if (tDatalist) {
    tDatalist.innerHTML = tempatNames.map(tempat => `<option value="${tempat}"></option>`).join("");
  }
  if (tInput) {
    tInput.placeholder = tempatNames.length ? "Ketik atau pilih tempat PKL..." : "Belum ada data DUDIKA";
  }

  const guruOptionsHtml = guruNames.length
    ? guruNames.map(name => `<option value="${name}">${name}</option>`).join("")
    : `<option value="">-- Belum ada data Guru --</option>`;

  if (gSelect) gSelect.innerHTML = guruOptionsHtml;
  if (admGuruSelect) admGuruSelect.innerHTML = guruOptionsHtml;
  if (profGuruSelect) profGuruSelect.innerHTML = guruOptionsHtml;
}

export function updateLoginHint() {
  const role = document.getElementById("loginRole").value;
  const label = document.getElementById("loginIdLabel");
  const input = document.getElementById("loginId");
  const hint = document.getElementById("loginHintText");
  if (role === "siswa") {
    label.textContent = "NISN Siswa";
    input.placeholder = "Contoh: 0091444386";
    hint.textContent = "Gunakan NISN terdaftar Anda. PIN standar awal: 1234";
  } else if (role === "guru") {
    label.textContent = "ID Guru Pembimbing";
    input.placeholder = "Masukkan ID Guru Pembimbing";
    hint.textContent = "Gunakan ID Guru Pembimbing dari Pokja PKL.";
  } else if (role === "dudika") {
    label.textContent = "ID Instansi / DUDIKA";
    input.placeholder = "Masukkan ID Instansi / DUDIKA";
    hint.textContent = "Gunakan ID DUDIKA dari sekolah.";
  } else {
    label.textContent = "ID Admin Sekolah";
    input.placeholder = "Masukkan ID Admin (Default: admin)";
    hint.textContent = "Default Admin: admin / 1234";
  }
}

export async function switchAuthTab(tab) {
  const isLogin = tab === "login";
  document.getElementById("loginForm").classList.toggle("hidden", !isLogin);
  document.getElementById("registerForm").classList.toggle("hidden", isLogin);
  document.getElementById("tabLoginBtn").className = isLogin
    ? "py-2 rounded-xl font-bold text-xs transition nav-item-active"
    : "py-2 rounded-xl font-semibold text-xs transition text-slate-600 hover:text-slate-900";
  document.getElementById("tabRegBtn").className = !isLogin
    ? "py-2 rounded-xl font-bold text-xs transition nav-item-active"
    : "py-2 rounded-xl font-semibold text-xs transition text-slate-600 hover:text-slate-900";

  if (!isLogin) {
    populateAllKelasDropdowns();
    // Hanya tarik daftar users saat user benar-benar membuka tab pendaftaran
    await getCachedUsers(false);
    refreshDynamicDropdowns();
  }
}

export function toggleRegFields() {
  const role = document.getElementById("regRole").value;
  document.getElementById("siswaExtraFields").classList.toggle("hidden", role !== "siswa");
  document.getElementById("dudikaExtraFields").classList.toggle("hidden", role !== "dudika");
}

export async function handleLogin(e, onLoginSuccess) {
  e.preventDefault();
  const role = document.getElementById("loginRole").value;
  const id = document.getElementById("loginId").value.trim();
  const pin = document.getElementById("loginPin").value.trim();
  const btn = document.getElementById("btnLoginSubmit");

  btn.disabled = true;
  btn.textContent = "Memverifikasi akun...";

  try {
    // Ambil 1 record user saja (~300 byte) saat login, bukan seluruh database!
    let user = await dbGetSingleUser(role, id);

    if (!user && role === "admin" && id === "admin" && pin === "1234") {
      user = { id: "admin", role: "admin", name: "Pokja PKL SMKN 1 Parittiga", pin: "1234" };
      await dbPut("users/admin_admin", user);
      invalidateUsersCache();
    }

    if (!user) {
      showPopupAlert("Akun Tidak Ditemukan", `ID "${id}" pada peran ${role.toUpperCase()} belum terdaftar.`, "error");
      return;
    }

    if (user.pin !== pin) {
      showPopupAlert("PIN / Kata Sandi Salah", "PIN atau kata sandi yang Anda masukkan tidak sesuai.", "error");
      return;
    }

    state.currentUser = user;
    if (onLoginSuccess) await onLoginSuccess(user);
  } finally {
    btn.disabled = false;
    btn.textContent = "Masuk ke Dashboard LMS →";
  }
}

export async function handleRegister(e) {
  e.preventDefault();
  const role = document.getElementById("regRole").value;
  const name = document.getElementById("regName").value.trim();
  const id = document.getElementById("regId").value.trim();
  const pin = document.getElementById("regPin").value.trim();

  const existing = await dbGetSingleUser(role, id);
  if (existing) {
    showPopupAlert("ID Sudah Terdaftar", `ID "${id}" sudah digunakan oleh akun lain.`, "error");
    return;
  }

  const users = await getCachedUsers(false);
  const newUser = { id, role, name, pin };

  if (role === "siswa") {
    const tempatInputVal = document.getElementById("regTempatSelect").value.trim();
    const guruVal = document.getElementById("regGuruSelect").value;
    if (!tempatInputVal || !guruVal) {
      showPopupAlert("Data Belum Lengkap", "Silakan isi Tempat PKL dan pilih Guru Pembimbing.", "error");
      return;
    }
    const existingTempats = getAvailableTempatNames();
    const matchedTempat = existingTempats.find(t => t.toLowerCase() === tempatInputVal.toLowerCase());
    const finalTempat = matchedTempat || tempatInputVal;

    newUser.kelas = document.getElementById("regKelas").value;
    newUser.tempat = finalTempat;
    newUser.guru = guruVal;
    newUser.guruChangeCount = 0;

    if (!matchedTempat) {
      const cleanInstId = finalTempat.toLowerCase().replace(/[^a-z0-9]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "") || `inst_${Date.now()}`;
      let dudikaKey = `dudika_${cleanInstId}`;
      if (users[dudikaKey]) dudikaKey = `dudika_${cleanInstId}_${Date.now()}`;
      const dudikaId = dudikaKey.replace(/^dudika_/, "");
      await dbPut(`users/${dudikaKey}`, {
        id: dudikaId,
        role: "dudika",
        name: `Pembimbing ${finalTempat}`,
        tempat: finalTempat,
        pimpinan: "",
        jabatan: "Pembimbing Lapangan",
        pin: "1234"
      });
    }
  } else if (role === "dudika") {
    const instansi = document.getElementById("regInstansiInput").value.trim();
    const pimpinan = document.getElementById("regPimpinanInput").value.trim();
    if (!instansi) {
      showPopupAlert("Instansi Wajib Diisi", "Silakan masukkan nama instansi / tempat PKL.", "error");
      return;
    }
    newUser.tempat = instansi;
    newUser.pimpinan = pimpinan;
  }

  await dbPut(`users/${role}_${id}`, newUser);
  invalidateUsersCache();
  showPopupAlert("Pendaftaran Berhasil", "Akun Anda berhasil dibuat. Silakan masuk sekarang.", "success");
  e.target.reset();
  await switchAuthTab("login");
  document.getElementById("loginRole").value = role;
  document.getElementById("loginId").value = id;
}

export async function logout() {
  await updateMyPresence(false, true);
  clearUserSession();
  state.currentUser = null;
  state.isFullDataLoaded = false;

  ["dashboardSiswa", "dashboardGuru", "dashboardDudika", "dashboardAdmin", "lmsWorkspace"].forEach(id => {
    document.getElementById(id).classList.add("hidden");
  });
  document.getElementById("authSection").classList.remove("hidden");
  document.getElementById("loginPin").value = "";
}

export async function openProfileModal() {
  if (!state.currentUser) return;
  populateAllKelasDropdowns();
  await getCachedUsers(false);
  refreshDynamicDropdowns();

  const u = state.currentUser;
  document.getElementById("profId").value = u.id;
  document.getElementById("profName").value = u.name || "";
  document.getElementById("profPhone").value = u.phone || "";
  document.getElementById("profPin").value = u.pin || "1234";

  const isSiswa = u.role === "siswa";
  const isDudika = u.role === "dudika";
  document.getElementById("profSiswaFields").classList.toggle("hidden", !isSiswa);
  document.getElementById("profDudikaFields").classList.toggle("hidden", !isDudika);

  if (isSiswa) {
    document.getElementById("profNis").value = u.nis || "";
    if (u.kelas) document.getElementById("profKelas").value = u.kelas;

    const usedChanges = Number(u.guruChangeCount || 0);
    const remainingChanges = Math.max(0, MAX_GURU_CHANGES - usedChanges);
    const guruSelect = document.getElementById("profGuruSelect");
    const badgeEl = document.getElementById("profGuruChangeBadge");
    const hintEl = document.getElementById("profGuruChangeHint");

    if (u.guru) {
      const hasOpt = Array.from(guruSelect.options).some(o => o.value === u.guru);
      if (!hasOpt) {
        const opt = document.createElement("option");
        opt.value = u.guru;
        opt.textContent = u.guru;
        guruSelect.appendChild(opt);
      }
      guruSelect.value = u.guru;
    }

    if (remainingChanges > 0) {
      guruSelect.disabled = false;
      badgeEl.className = "text-[11px] font-bold px-2 py-0.5 rounded-full bg-violet-100 text-violet-800";
      badgeEl.textContent = `Sisa kuota ubah: ${remainingChanges}x`;
      hintEl.textContent = `Anda dapat mengubah pilihan Guru Pembimbing maksimal ${MAX_GURU_CHANGES} kali (sudah digunakan ${usedChanges} kali).`;
    } else {
      guruSelect.disabled = true;
      badgeEl.className = "text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800";
      badgeEl.textContent = "Kuota ubah habis (0/3)";
      hintEl.textContent = "Batas perubahan Guru Pembimbing (3 kali) telah tercapai. Hubungi Admin Sekolah jika perlu perubahan.";
    }
  }

  if (isDudika) {
    document.getElementById("profPimpinan").value = u.pimpinan || getPimpinanByTempat(u.tempat) || "";
    document.getElementById("profJabatan").value = u.jabatan || "";
  }
  document.getElementById("profileModal").classList.remove("hidden");
}

export function closeProfileModal() {
  document.getElementById("profileModal").classList.add("hidden");
}

export async function handleUpdateOwnProfile(e, onUpdated) {
  e.preventDefault();
  if (!state.currentUser) return;

  const u = state.currentUser;
  u.name = document.getElementById("profName").value.trim();
  u.phone = document.getElementById("profPhone").value.trim();
  u.pin = document.getElementById("profPin").value.trim();

  let guruChangedAlert = "";

  if (u.role === "siswa") {
    u.nis = document.getElementById("profNis").value.trim();
    u.kelas = document.getElementById("profKelas").value;

    const selectedGuru = document.getElementById("profGuruSelect").value;
    const oldGuru = u.guru || "";
    const usedChanges = Number(u.guruChangeCount || 0);

    if (selectedGuru && selectedGuru !== oldGuru) {
      if (usedChanges >= MAX_GURU_CHANGES) {
        showPopupAlert("Batas Ubah Guru Tercapai", `Anda sudah mengubah Guru Pembimbing sebanyak ${MAX_GURU_CHANGES} kali.`, "error");
        return;
      }
      const nextCount = usedChanges + 1;
      u.guru = selectedGuru;
      u.guruChangeCount = nextCount;
      guruChangedAlert = `
Guru Pembimbing diperbarui menjadi: ${selectedGuru} (Sisa kuota ubah: ${MAX_GURU_CHANGES - nextCount}x).`;
    }
  } else if (u.role === "dudika") {
    u.pimpinan = document.getElementById("profPimpinan").value.trim();
    u.jabatan = document.getElementById("profJabatan").value.trim();
  }

  const key = `${u.role}_${u.id}`;
  await dbPut(`users/${key}`, u);
  invalidateUsersCache();
  saveUserSession(u);

  closeProfileModal();
  showPopupAlert("Profil Diperbarui", `Data profil & PIN Anda berhasil disimpan.${guruChangedAlert}`, "success");
  if (onUpdated) await onUpdated();
}
