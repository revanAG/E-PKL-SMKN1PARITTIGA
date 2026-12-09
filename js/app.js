// =========================================================================
// ENTRY POINT UTAMA E-PKL LMS: ROUTING TAB, SMART SYNC & EVENT BINDING
// =========================================================================
import { PAGE_SIZE, state } from './config.js';
import {
  dbGet, dbGetLimited, dbGetEqualTo, getCachedUsers,
  updateMyPresence, fetchScopedGradesAndReports
} from './firebase.js';
import {
  getInitials, showPopupAlert, closeCustomAlert,
  onAbsenPeriodModeChange, resetAbsenDateFilter,
  downloadTemplateGuruXLSX, downloadTemplateDudikaXLSX, handleUploadUsersExcel,
  downloadStudentPDF
} from './utils.js';
import {
  saveUserSession, clearUserSession, getSavedSession,
  populateAllKelasDropdowns, refreshDynamicDropdowns,
  updateLoginHint, switchAuthTab, toggleRegFields,
  handleLogin, handleRegister, logout,
  openProfileModal, closeProfileModal, handleUpdateOwnProfile
} from './auth.js';
import {
  renderSiswa, clearJurnalPhoto, handleJurnalPhotoChange, submitJurnal,
  openEditJurnalModal, closeEditJurnalModal, removeEditJurnalPhoto,
  handleEditJurnalPhotoChange, submitEditJurnal, deleteJurnalEntry,
  handleUploadReportPDF, openAbsenModal, closeAbsenModal, parseManualCoords,
  refreshAbsenLocation, clearAbsenPhoto, handleAbsenPhotoChange, submitAbsenWithProof,
  openIzinSakitModal, closeIzinSakitModal, clearIzinSakitPhoto,
  refreshIzinSakitWatermark, handleIzinSakitPhotoChange, submitIzinSakitAbsen,
  onManualReasonSelectChange, openManualAbsenModal, validateManualSusulanDate,
  closeManualAbsenModal, onManualTipeChange, clearManualAbsenPhoto,
  refreshManualPhotoWatermark, handleManualAbsenPhotoChange, submitManualSusulanAbsen,
  openPhotoViewer, openJurnalPhotoViewer, closePhotoViewer
} from './siswa.js';
import {
  renderGuru, prefillGuruGradeForm, selectSiswaForGuruGrade,
  renderGuruPenilaianTable, renderGuruSiswaTable, editPimpinanDudikaFromGuru,
  renderGuruAbsensi, renderGuruJurnalTable, verifikasiJurnal,
  verifikasiSemuaJurnalGuru, submitNilaiGuru
} from './guru.js';
import {
  renderDudika, submitDataPimpinanDudika, renderDudikaSiswaTable,
  prefillDudikaGradeForm, selectSiswaForDudikaGrade, submitNilaiDudika,
  renderDudikaPenilaianTable, renderDudikaAbsensi, renderDudikaJurnalTab,
  parafJurnalDudika, parafSemuaJurnalDudika
} from './dudika.js';
import {
  renderAdmin, renderAdminTable, renderAdminAbsenTab, renderAdminJurnalTab,
  renderAdminUsersTable, toggleSelectUser, toggleSelectAllUsers,
  deleteSingleUser, deleteSelectedUsers, bulkDeleteByCategory,
  openAdminEditModal, closeAdminEditModal, handleAdminSaveUser,
  exportRekapNilaiXLSX, exportRekapAbsensiXLSX, exportRekapJurnalXLSX,
  exportRekapPenggunaXLSX
} from './admin.js';

function normStr(val) {
  return String(val || "").trim().toLowerCase();
}

// =========================================================================
// SMART BANDWIDTH SYNC ENGINE (SCOPED & LIMIT-TO-LAST QUERIES)
// =========================================================================
export async function syncAll(forceUsers = false) {
  if (state.isSyncInProgress || !state.currentUser) return;
  state.isSyncInProgress = true;

  try {
    const u = state.currentUser;
    const users = await getCachedUsers(forceUsers);

    if (u.role === "siswa") {
      // Siswa hanya mengunduh jurnal, absensi, nilai & meta laporan MILIKNYA SENDIRI!
      const [myJournals, myAttendance, myGrade, myReportMeta, presence] = await Promise.all([
        dbGetEqualTo("journals", "siswaId", u.id),
        dbGetEqualTo("attendance", "siswaId", u.id),
        dbGet(`grades/${u.id}`).catch(() => ({})),
        dbGet(`reportsMeta/${u.id}`).catch(() => ({})),
        dbGet("presence").catch(() => ({}))
      ]);
      state.dbCache.journals = myJournals;
      state.dbCache.attendance = myAttendance;
      state.dbCache.grades = myGrade ? { [u.id]: myGrade } : {};
      state.dbCache.reportsMeta = myReportMeta && myReportMeta.fileName ? { [u.id]: myReportMeta } : {};
      state.dbCache.presence = presence;

    } else if (u.role === "guru") {
      // Guru mengunduh jurnal, absensi, nilai & meta laporan berdasarkan ID SISWA BIMBINGANNYA!
      const allUsers = Object.values(users || {}).filter(Boolean);
      const myGuruName = normStr(u.name);
      const mySiswaIds = allUsers
        .filter(s => s.role === "siswa" && normStr(s.guru) === myGuruName)
        .map(s => s.id);

      const [journalChunks, attendanceChunks, scopedData, presence] = await Promise.all([
        Promise.all(mySiswaIds.map(sid => dbGetEqualTo("journals", "siswaId", sid))),
        Promise.all(mySiswaIds.map(sid => dbGetEqualTo("attendance", "siswaId", sid))),
        fetchScopedGradesAndReports(mySiswaIds),
        dbGet("presence").catch(() => ({}))
      ]);
      state.dbCache.journals = Object.assign({}, ...journalChunks);
      state.dbCache.attendance = Object.assign({}, ...attendanceChunks);
      state.dbCache.grades = scopedData.grades;
      state.dbCache.reportsMeta = scopedData.reportsMeta;
      state.dbCache.presence = presence;

    } else if (u.role === "dudika") {
      // DUDIKA mengunduh jurnal, absensi, nilai & meta laporan berdasarkan ID SISWA DI INSTANSINYA!
      const allUsers = Object.values(users || {}).filter(Boolean);
      const myTempat = normStr(u.tempat);
      const mySiswaIds = allUsers
        .filter(s => s.role === "siswa" && normStr(s.tempat) === myTempat)
        .map(s => s.id);

      const [journalChunks, attendanceChunks, scopedData, presence] = await Promise.all([
        Promise.all(mySiswaIds.map(sid => dbGetEqualTo("journals", "siswaId", sid))),
        Promise.all(mySiswaIds.map(sid => dbGetEqualTo("attendance", "siswaId", sid))),
        fetchScopedGradesAndReports(mySiswaIds),
        dbGet("presence").catch(() => ({}))
      ]);
      state.dbCache.journals = Object.assign({}, ...journalChunks);
      state.dbCache.attendance = Object.assign({}, ...attendanceChunks);
      state.dbCache.grades = scopedData.grades;
      state.dbCache.reportsMeta = scopedData.reportsMeta;
      state.dbCache.presence = presence;

    } else if (u.role === "admin") {
      // Admin memuat 200 record terbaru secara default; tombol "Semua Riwayat" memuat keseluruhan bila perlu
      const [journals, attendance, grades, reportsMeta, presence] = await Promise.all([
        state.isFullDataLoaded ? dbGet("journals").catch(() => ({})) : dbGetLimited("journals", 200),
        state.isFullDataLoaded ? dbGet("attendance").catch(() => ({})) : dbGetLimited("attendance", 200),
        dbGet("grades").catch(() => ({})),
        dbGet("reportsMeta").catch(() => ({})),
        dbGet("presence").catch(() => ({}))
      ]);
      state.dbCache.journals = journals;
      state.dbCache.attendance = attendance;
      state.dbCache.grades = grades;
      state.dbCache.reportsMeta = reportsMeta;
      state.dbCache.presence = presence;
    }

    if (users[`${u.role}_${u.id}`]) {
      state.currentUser = users[`${u.role}_${u.id}`];
      saveUserSession(state.currentUser);
      buildSidebarNavigation();
    }

    await updateMyPresence(true, false);
    renderDashboard();
  } finally {
    state.isSyncInProgress = false;
  }
}

export async function loadFullAdminHistory() {
  state.isFullDataLoaded = true;
  const btn1 = document.getElementById("btnLoadFullAbsenAdmin");
  const btn2 = document.getElementById("btnLoadFullJurnalAdmin");
  if (btn1) btn1.textContent = "⏳ Memuat...";
  if (btn2) btn2.textContent = "⏳ Memuat...";

  await syncAll(true);

  if (btn1) btn1.textContent = "✓ Semua Riwayat Dimuat";
  if (btn2) btn2.textContent = "✓ Semua Riwayat Dimuat";
  showPopupAlert("Seluruh Riwayat Dimuat", "Seluruh riwayat absensi & jurnal lama dari database telah dimuat.", "success");
}

// =========================================================================
// NAVIGASI SIDEBAR & TAB ROUTING
// =========================================================================
export function buildSidebarNavigation() {
  const u = state.currentUser;
  if (!u) return;
  const menuEl = document.getElementById("sidebarMainMenu");
  const quickEl = document.getElementById("topBarQuickActions");
  if (!menuEl || !quickEl) return;

  document.getElementById("sidebarAvatarCircle").textContent = getInitials(u.name);
  document.getElementById("sidebarUserName").textContent = u.name;

  const roleTitles = {
    admin: "Admin Sekolah / Pokja PKL",
    siswa: `Siswa • ${u.kelas || "PKL"}`,
    guru: "Guru Pembimbing PKL",
    dudika: `DUDIKA • ${u.tempat || ""}`
  };
  document.getElementById("sidebarUserRole").textContent = roleTitles[u.role] || u.role;

  if (u.role === "admin") {
    menuEl.innerHTML = `
      <button onclick="switchAdminTab('rekap')" id="navAdmin_rekap" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-users w-4 text-center"></i> Rekap Siswa & Nilai
      </button>
      <button onclick="switchAdminTab('absen')" id="navAdmin_absen" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-user-check w-4 text-center"></i> Rekap Absensi
      </button>
      <button onclick="switchAdminTab('jurnal')" id="navAdmin_jurnal" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-book w-4 text-center"></i> Rekap Jurnal
      </button>
      <button onclick="switchAdminTab('users')" id="navAdmin_users" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-file-excel w-4 text-center"></i> Akun & Excel
      </button>
    `;
    quickEl.innerHTML = `
      <button onclick="syncAll(true)" class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-3 py-2 rounded-full transition" title="Segarkan Data"><i class="fa-solid fa-rotate"></i></button>
      <button onclick="exportRekapNilaiXLSX()" class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3.5 py-2 rounded-full shadow-2xs transition">⬇ Nilai .XLSX</button>
      <button onclick="exportRekapAbsensiXLSX()" class="bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold px-3.5 py-2 rounded-full shadow-2xs transition">⬇ Absen .XLSX</button>
    `;
  } else if (u.role === "siswa") {
    menuEl.innerHTML = `
      <button onclick="switchSiswaTab('utama')" id="navSiswa_utama" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-pen-to-square w-4 text-center"></i> Jurnal & Laporan PDF
      </button>
      <button onclick="switchSiswaTab('absen')" id="navSiswa_absen" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-clock w-4 text-center"></i> Rekap Absen (<span id="badgeSiswaAbsenCount">0</span>)
      </button>
      <button onclick="switchSiswaTab('jurnal')" id="navSiswa_jurnal" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-book-open w-4 text-center"></i> Rekap Jurnal (<span id="badgeSiswaJurnalCount">0</span>)
      </button>
    `;
    quickEl.innerHTML = `
      <button onclick="syncAll(true)" class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-3 py-2 rounded-full transition" title="Segarkan Data"><i class="fa-solid fa-rotate"></i></button>
    `;
  } else if (u.role === "guru") {
    menuEl.innerHTML = `
      <button onclick="switchGuruTab('utama')" id="navGuru_utama" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-user-graduate w-4 text-center"></i> Siswa Bimbingan (<span id="badgeGuruCount">0</span>)
      </button>
      <button onclick="switchGuruTab('penilaian')" id="navGuru_penilaian" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-award w-4 text-center"></i> Penilaian (<span id="badgeGuruGradedCount">0/0</span>)
      </button>
      <button onclick="switchGuruTab('absen')" id="navGuru_absen" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-user-check w-4 text-center"></i> Rekap Absensi
      </button>
      <button onclick="switchGuruTab('jurnal')" id="navGuru_jurnal" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-clipboard-check w-4 text-center"></i> Verifikasi Jurnal
      </button>
    `;
    quickEl.innerHTML = `
      <button onclick="syncAll(true)" class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-3 py-2 rounded-full transition" title="Segarkan Data"><i class="fa-solid fa-rotate"></i></button>
      <button onclick="exportRekapNilaiXLSX()" class="bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold px-3.5 py-2 rounded-full shadow-2xs">⬇ Rekap Nilai</button>
    `;
  } else if (u.role === "dudika") {
    menuEl.innerHTML = `
      <button onclick="switchDudikaTab('utama')" id="navDudika_utama" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-users w-4 text-center"></i> Siswa PKL (<span id="badgeDudikaCount">0</span>)
      </button>
      <button onclick="switchDudikaTab('penilaian')" id="navDudika_penilaian" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-award w-4 text-center"></i> Penilaian (<span id="badgeDudikaGradedCount">0/0</span>)
      </button>
      <button onclick="switchDudikaTab('absen')" id="navDudika_absen" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-user-check w-4 text-center"></i> Rekap Absensi
      </button>
      <button onclick="switchDudikaTab('jurnal')" id="navDudika_jurnal" class="w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl transition text-left">
        <i class="fa-solid fa-signature w-4 text-center"></i> Paraf Jurnal
      </button>
    `;
    quickEl.innerHTML = `
      <button onclick="syncAll(true)" class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold px-3 py-2 rounded-full transition" title="Segarkan Data"><i class="fa-solid fa-rotate"></i></button>
      <button onclick="exportRekapAbsensiXLSX()" class="bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold px-3.5 py-2 rounded-full shadow-2xs">⬇ Rekap Absen</button>
    `;
  }
}

function highlightSidebarItem(prefix, activeKey) {
  document.querySelectorAll(`[id^="${prefix}"]`).forEach(btn => {
    if (btn.id === `${prefix}${activeKey}`) {
      btn.className = "w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-bold rounded-xl nav-item-active transition text-left";
    } else {
      btn.className = "w-full flex items-center gap-3 px-3.5 py-2.5 text-xs font-semibold rounded-xl nav-item-idle transition text-left";
    }
  });
}

export function switchAdminTab(tab) {
  state.currentAdminTab = tab;
  ["rekap", "absen", "jurnal", "users"].forEach(t => {
    const cap = t.charAt(0).toUpperCase() + t.slice(1);
    document.getElementById(`adminTab${cap}`)?.classList.toggle("hidden", t !== tab);
  });
  highlightSidebarItem("navAdmin_", tab);
  const titles = { rekap: "Rekap Siswa & Nilai", absen: "Rekap Absensi Siswa", jurnal: "Rekap Jurnal Harian", users: "Akun & Import Excel" };
  document.getElementById("topBarTitle").textContent = titles[tab] || "Dashboard Admin";

  if (tab === "rekap") renderAdminTable();
  else if (tab === "absen") renderAdminAbsenTab();
  else if (tab === "jurnal") renderAdminJurnalTab();
  else if (tab === "users") renderAdminUsersTable();
}

export function switchSiswaTab(tab) {
  ["utama", "absen", "jurnal"].forEach(t => {
    const cap = t.charAt(0).toUpperCase() + t.slice(1);
    document.getElementById(`siswaTab${cap}`)?.classList.toggle("hidden", t !== tab);
  });
  highlightSidebarItem("navSiswa_", tab);
  const titles = { utama: "Dashboard Siswa PKL", absen: "Riwayat Absensi Saya", jurnal: "Logbook Kegiatan Saya" };
  document.getElementById("topBarTitle").textContent = titles[tab] || "Dashboard Siswa";
}

export function switchGuruTab(tab) {
  ["utama", "penilaian", "absen", "jurnal"].forEach(t => {
    const cap = t.charAt(0).toUpperCase() + t.slice(1);
    document.getElementById(`guruTab${cap}`)?.classList.toggle("hidden", t !== tab);
  });
  highlightSidebarItem("navGuru_", tab);
  const titles = { utama: "Monitoring Siswa Bimbingan", penilaian: "Penilaian Laporan & Bimbingan", absen: "Rekap Absensi Bimbingan", jurnal: "Verifikasi Jurnal Siswa" };
  document.getElementById("topBarTitle").textContent = titles[tab] || "Dashboard Guru";
}

export function switchDudikaTab(tab) {
  ["utama", "penilaian", "absen", "jurnal"].forEach(t => {
    const cap = t.charAt(0).toUpperCase() + t.slice(1);
    document.getElementById(`dudikaTab${cap}`)?.classList.toggle("hidden", t !== tab);
  });
  highlightSidebarItem("navDudika_", tab);
  const titles = { utama: "Dashboard Pembimbing DUDIKA", penilaian: "Penilaian Kompetensi Kerja Nyata", absen: "Absensi Siswa di Instansi", jurnal: "Paraf Logbook Harian" };
  document.getElementById("topBarTitle").textContent = titles[tab] || "Dashboard DUDIKA";
}

export function renderDashboard() {
  const u = state.currentUser;
  if (!u) return;
  ["dashboardSiswa", "dashboardGuru", "dashboardDudika", "dashboardAdmin"].forEach(id => {
    document.getElementById(id).classList.add("hidden");
  });

  if (u.role === "siswa") {
    document.getElementById("dashboardSiswa").classList.remove("hidden");
    renderSiswa();
  } else if (u.role === "guru") {
    document.getElementById("dashboardGuru").classList.remove("hidden");
    renderGuru();
  } else if (u.role === "dudika") {
    document.getElementById("dashboardDudika").classList.remove("hidden");
    renderDudika();
  } else if (u.role === "admin") {
    document.getElementById("dashboardAdmin").classList.remove("hidden");
    renderAdmin();
  }
}

export async function activateUserWorkspace(user) {
  state.currentUser = user;
  saveUserSession(user);

  document.getElementById("authSection").classList.add("hidden");
  document.getElementById("lmsWorkspace").classList.remove("hidden");
  buildSidebarNavigation();

  if (user.role === "admin") switchAdminTab("rekap");
  else if (user.role === "siswa") switchSiswaTab("utama");
  else if (user.role === "guru") switchGuruTab("utama");
  else if (user.role === "dudika") switchDudikaTab("utama");

  await syncAll(true);
}

// =========================================================================
// PAGINASI & PENCARIAN UNIVERSAL
// =========================================================================
export function resetPageState(section) {
  state.pageState[section] = 1;
}

function triggerSectionRender(section) {
  if (section === "admin_rekap") renderAdminTable();
  else if (section === "admin_absen") renderAdminAbsenTab();
  else if (section === "admin_jurnal") renderAdminJurnalTab();
  else if (section === "admin_users") renderAdminUsersTable();
  else if (section === "siswa_absen" || section === "siswa_jurnal") renderSiswa();
  else if (section === "guru_siswa") renderGuruSiswaTable();
  else if (section === "guru_penilaian") renderGuruPenilaianTable();
  else if (section === "guru_absen") renderGuruAbsensi();
  else if (section === "guru_jurnal") renderGuruJurnalTable();
  else if (section === "dudika_siswa") renderDudikaSiswaTable();
  else if (section === "dudika_penilaian") renderDudikaPenilaianTable();
  else if (section === "dudika_absen") renderDudikaAbsensi();
  else if (section === "dudika_jurnal") renderDudikaJurnalTab();
}

export function debouncedSearch(section) {
  clearTimeout(state.searchTimers[section]);
  state.searchTimers[section] = setTimeout(() => {
    state.pageState[section] = 1;
    triggerSectionRender(section);
  }, 250);
}

export function changePage(section, newPage) {
  state.pageState[section] = newPage;
  triggerSectionRender(section);
}

// =========================================================================
// EXPOSE GLOBAL FUNCTIONS KE WINDOW UNTUK INLINE HTML HANDLERS
// =========================================================================
Object.assign(window, {
  toggleMobileSidebar: () => document.getElementById("sidebarCollapsible")?.classList.toggle("hidden"),
  syncAll,
  loadFullAdminHistory,
  resetPageState,
  debouncedSearch,
  changePage,
  closeCustomAlert,
  onAbsenPeriodModeChange,
  resetAbsenDateFilter,
  downloadTemplateGuruXLSX,
  downloadTemplateDudikaXLSX,
  handleUploadUsersExcel: (role) => handleUploadUsersExcel(role, syncAll),
  downloadStudentPDF,

  // Auth & Profile
  updateLoginHint,
  switchAuthTab,
  toggleRegFields,
  handleLogin: (e) => handleLogin(e, activateUserWorkspace),
  handleRegister,
  logout,
  openProfileModal,
  closeProfileModal,
  handleUpdateOwnProfile: (e) => handleUpdateOwnProfile(e, () => syncAll(true)),

  // Navigation Tabs
  switchAdminTab,
  switchSiswaTab,
  switchGuruTab,
  switchDudikaTab,

  // Siswa
  clearJurnalPhoto,
  handleJurnalPhotoChange,
  submitJurnal: (e) => submitJurnal(e, syncAll),
  openEditJurnalModal,
  closeEditJurnalModal,
  removeEditJurnalPhoto,
  handleEditJurnalPhotoChange,
  submitEditJurnal: (e) => submitEditJurnal(e, syncAll),
  deleteJurnalEntry: (jId) => deleteJurnalEntry(jId, syncAll),
  handleUploadReportPDF: (e) => handleUploadReportPDF(e, syncAll),
  openAbsenModal,
  closeAbsenModal,
  parseManualCoords,
  refreshAbsenLocation,
  clearAbsenPhoto,
  handleAbsenPhotoChange,
  submitAbsenWithProof: (e) => submitAbsenWithProof(e, syncAll),
  openIzinSakitModal,
  closeIzinSakitModal,
  clearIzinSakitPhoto,
  refreshIzinSakitWatermark,
  handleIzinSakitPhotoChange,
  submitIzinSakitAbsen: (e) => submitIzinSakitAbsen(e, syncAll),
  onManualReasonSelectChange,
  openManualAbsenModal,
  validateManualSusulanDate,
  closeManualAbsenModal,
  onManualTipeChange,
  clearManualAbsenPhoto,
  refreshManualPhotoWatermark,
  handleManualAbsenPhotoChange,
  submitManualSusulanAbsen: (e) => submitManualSusulanAbsen(e, syncAll),
  openPhotoViewer,
  openJurnalPhotoViewer,
  closePhotoViewer,

  // Guru
  renderGuruSiswaTable,
  renderGuruPenilaianTable,
  renderGuruAbsensi,
  renderGuruJurnalTable,
  prefillGuruGradeForm,
  selectSiswaForGuruGrade,
  editPimpinanDudikaFromGuru: (enc) => editPimpinanDudikaFromGuru(enc, syncAll),
  verifikasiJurnal: (jId, st) => verifikasiJurnal(jId, st, syncAll),
  verifikasiSemuaJurnalGuru: () => verifikasiSemuaJurnalGuru(syncAll),
  submitNilaiGuru: (e) => submitNilaiGuru(e, syncAll),

  // DUDIKA
  submitDataPimpinanDudika: (e) => submitDataPimpinanDudika(e, syncAll, buildSidebarNavigation),
  renderDudikaSiswaTable,
  renderDudikaPenilaianTable,
  renderDudikaAbsensi,
  renderDudikaJurnalTab,
  prefillDudikaGradeForm,
  selectSiswaForDudikaGrade,
  submitNilaiDudika: (e) => submitNilaiDudika(e, syncAll),
  parafJurnalDudika: (jId) => parafJurnalDudika(jId, syncAll),
  parafSemuaJurnalDudika: () => parafSemuaJurnalDudika(syncAll),

  // Admin
  renderAdminTable,
  renderAdminAbsenTab,
  renderAdminJurnalTab,
  renderAdminUsersTable,
  toggleSelectUser,
  toggleSelectAllUsers,
  deleteSingleUser: (key) => deleteSingleUser(key, syncAll),
  deleteSelectedUsers: () => deleteSelectedUsers(syncAll),
  bulkDeleteByCategory: (cat) => bulkDeleteByCategory(cat, syncAll),
  openAdminEditModal,
  closeAdminEditModal,
  handleAdminSaveUser: (e) => handleAdminSaveUser(e, syncAll),
  exportRekapNilaiXLSX,
  exportRekapAbsensiXLSX,
  exportRekapJurnalXLSX,
  exportRekapPenggunaXLSX
});

// =========================================================================
// INISIALISASI SAAT HALAMAN DIMUAT
// =========================================================================
populateAllKelasDropdowns();

setInterval(() => {
  const el = document.getElementById("liveHeaderClock");
  if (el && !document.hidden) {
    el.textContent = new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " WIB";
  }
}, 1000);

window.addEventListener("storage", (e) => {
  if (e.key === "epkl_user_session_v2" && !e.newValue && state.currentUser) {
    state.currentUser = null;
    ["dashboardSiswa", "dashboardGuru", "dashboardDudika", "dashboardAdmin", "lmsWorkspace"].forEach(id => {
      document.getElementById(id).classList.add("hidden");
    });
    document.getElementById("authSection").classList.remove("hidden");
  }
});

// Mode Eco-Bandwidth: Sinkronisasi otomatis setiap 120 detik saat tab aktif
setInterval(() => {
  if (state.currentUser && !document.hidden) {
    syncAll(false);
  }
}, 120000);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.currentUser) {
    updateMyPresence(true, false);
  }
});

window.addEventListener("beforeunload", () => {
  if (!state.currentUser) return;
  const key = `${state.currentUser.role}_${state.currentUser.id}`;
  const url = `https://epkl-smkn1-parittiga-default-rtdb.asia-southeast1.firebasedatabase.app/presence/${key}.json`;
  const payload = JSON.stringify({ online: false, lastSeen: Date.now(), name: state.currentUser.name, role: state.currentUser.role });
  if (navigator.sendBeacon) {
    navigator.sendBeacon(url, new Blob([payload], { type: "application/json" }));
  }
});

// Pemulihan Sesi Login (Tanpa unduh seluruh users jika belum login!)
(async function restoreSessionOnLoad() {
  const saved = getSavedSession();
  if (!saved) return;

  const btnLogin = document.getElementById("btnLoginSubmit");
  if (btnLogin) {
    btnLogin.disabled = true;
    btnLogin.textContent = "Memulihkan sesi login...";
  }

  try {
    const users = await getCachedUsers(false);
    const user = users[`${saved.role}_${saved.id}`];
    if (!user) {
      clearUserSession();
      return;
    }
    await activateUserWorkspace(user);
  } finally {
    if (btnLogin) {
      btnLogin.disabled = false;
      btnLogin.textContent = "Masuk ke Dashboard LMS →";
    }
  }
})();
