// =========================================================================
// MODUL ADMIN SEKOLAH / POKJA PKL: REKAPITULASI, MANAJEMEN AKUN & EKSPOR XLSX
// =========================================================================
import { PAGE_SIZE, MAX_GURU_CHANGES, state } from './config.js';
import { dbPut, dbPatch, dbDelete, invalidateUsersCache, isUserOnline } from './firebase.js';
import {
  getPimpinanByTempat, getPembimbingDudikaByTempat, populateAllKelasDropdowns, refreshDynamicDropdowns
} from './auth.js';
import {
  getInitials, showPopupAlert, showPopupConfirm, renderPaginationControls,
  renderAbsenBadgeWithTimeStatus, renderLocationCellHTML, renderPhotoCellHTML,
  renderJurnalPhotoCellHTML, renderAttendanceProgressHTML, renderGradePillHTML,
  renderReportActionCell, resolveAbsenDateRange, matchesAbsenDateFilter,
  updateAbsenPeriodBadge, downloadWorkbookXLSX
} from './utils.js';

function getStatusBadgeHTML(role, id) {
  const online = isUserOnline(role, id);
  if (online) {
    return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
      <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> Online
    </span>`;
  }
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-400">
    <span class="w-1.5 h-1.5 rounded-full bg-slate-300"></span> Offline
  </span>`;
}

export function renderAdmin() {
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const siswaList = allUsers.filter(u => u.role === "siswa");
  const guruList = allUsers.filter(u => u.role === "guru");
  const dudikaList = allUsers.filter(u => u.role === "dudika");

  document.getElementById("statTotalSiswa").textContent = siswaList.length;
  document.getElementById("statOnlineSiswa").textContent = `${siswaList.filter(u => isUserOnline("siswa", u.id)).length} Online`;

  document.getElementById("statTotalGuru").textContent = guruList.length;
  document.getElementById("statOnlineGuru").textContent = `${guruList.filter(u => isUserOnline("guru", u.id)).length} Online`;

  document.getElementById("statTotalDudika").textContent = dudikaList.length;
  document.getElementById("statOnlineDudika").textContent = `${dudikaList.filter(u => isUserOnline("dudika", u.id)).length} Online`;

  const reportCount = Object.values(state.dbCache.reportsMeta || {}).filter(r => r && r.fileName).length;
  document.getElementById("statTotalReports").textContent = reportCount;
  document.getElementById("statTotalJurnal").textContent = `${Object.keys(state.dbCache.journals || {}).length} Logbook`;

  if (state.currentAdminTab === "rekap") renderAdminTable();
  else if (state.currentAdminTab === "absen") renderAdminAbsenTab();
  else if (state.currentAdminTab === "jurnal") renderAdminJurnalTab();
  else if (state.currentAdminTab === "users") renderAdminUsersTable();
}

export function renderAdminTable() {
  const search = (document.getElementById("adminSearchInput")?.value || "").toLowerCase();
  const kelasFilter = document.getElementById("adminRekapKelasFilter")?.value || "all";
  const sortBy = document.getElementById("adminRekapSort")?.value || "name_asc";

  let allSiswa = Object.values(state.dbCache.users || {}).filter(u => u && u.role === "siswa");
  if (kelasFilter !== "all") allSiswa = allSiswa.filter(s => (s.kelas || "") === kelasFilter);

  if (search) {
    allSiswa = allSiswa.filter(s =>
      (s.name || "").toLowerCase().includes(search) ||
      (s.id || "").toLowerCase().includes(search) ||
      (s.kelas || "").toLowerCase().includes(search) ||
      (s.tempat || "").toLowerCase().includes(search) ||
      (s.guru || "").toLowerCase().includes(search)
    );
  }

  const allAttendance = Object.values(state.dbCache.attendance || {});
  const hadirMap = {};
  allAttendance.forEach(a => {
    if (a && a.tipe === "Masuk" && a.siswaId) hadirMap[a.siswaId] = (hadirMap[a.siswaId] || 0) + 1;
  });

  const getNilaiAkhirNum = (sId) => {
    const g = state.dbCache.grades[sId] || {};
    if (g.dudikaAvg != null && g.guruScore != null) return (g.dudikaAvg * 0.6) + (g.guruScore * 0.4);
    return -1;
  };

  allSiswa.sort((a, b) => {
    if (sortBy === "name_asc") return (a.name || "").localeCompare(b.name || "");
    if (sortBy === "name_desc") return (b.name || "").localeCompare(a.name || "");
    if (sortBy === "kelas_asc") return (a.kelas || "").localeCompare(b.kelas || "") || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "tempat_asc") return (a.tempat || "").localeCompare(b.tempat || "") || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "guru_asc") return (a.guru || "").localeCompare(b.guru || "") || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "hadir_desc") return (hadirMap[b.id] || 0) - (hadirMap[a.id] || 0);
    if (sortBy === "nilai_desc") return getNilaiAkhirNum(b.id) - getNilaiAkhirNum(a.id);
    if (sortBy === "online_desc") return Number(isUserOnline("siswa", b.id)) - Number(isUserOnline("siswa", a.id));
    return 0;
  });

  const page = state.pageState.admin_rekap;
  const pagedList = allSiswa.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const allJournals = Object.values(state.dbCache.journals || {});

  document.getElementById("adminRekapTable").innerHTML = pagedList.map(s => {
    const g = state.dbCache.grades[s.id] || {};
    const hadir = hadirMap[s.id] || 0;
    const jOk = allJournals.filter(j => j.siswaId === s.id && j.statusGuru === "Disetujui").length;
    const nD = g.dudikaAvg ?? "-";
    const nG = g.guruScore ?? "-";
    const nA = (nD !== "-" && nG !== "-") ? ((nD * 0.6) + (nG * 0.4)).toFixed(1) : "-";
    const pimpinan = getPimpinanByTempat(s.tempat);
    const pembimbingDudika = getPembimbingDudikaByTempat(s.tempat);

    return `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="py-3.5 pl-5 pr-2">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-full bg-violet-100 text-violet-700 font-bold text-xs flex items-center justify-center shrink-0">
              ${getInitials(s.name)}
            </div>
            <div>
              <div class="font-bold text-slate-800 flex items-center gap-1.5">
                <span>${s.name}</span>
                ${getStatusBadgeHTML("siswa", s.id)}
              </div>
              <div class="text-[11px] text-slate-400">NISN: ${s.id}</div>
            </div>
          </div>
        </td>
        <td class="py-3.5 px-3"><span class="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-600">${s.kelas || "-"}</span></td>
        <td class="py-3.5 px-3">
          <div class="font-semibold text-slate-800">${s.tempat || "-"}</div>
          <div class="text-[11px] text-slate-400 mt-0.5">Guru: ${s.guru || "-"}</div>
          <div class="text-[11px] text-amber-700">Pimpinan: ${pimpinan || "-"} • Pemb: ${pembimbingDudika || "-"}</div>
        </td>
        <td class="py-3.5 px-3">${renderAttendanceProgressHTML(hadir)}</td>
        <td class="py-3.5 px-3 text-center font-bold text-slate-700">${jOk}</td>
        <td class="py-3.5 px-3 text-center">${renderReportActionCell(s.id)}</td>
        <td class="py-3.5 px-3 text-center">${renderGradePillHTML(nD)}</td>
        <td class="py-3.5 px-3 text-center">${renderGradePillHTML(nG)}</td>
        <td class="py-3.5 px-3 text-center">${renderGradePillHTML(nA)}</td>
        <td class="py-3.5 pr-5 pl-2 text-right">
          <button onclick="openAdminEditModal('siswa_${s.id}')" class="w-8 h-8 rounded-full hover:bg-slate-100 text-slate-400 hover:text-violet-700 transition inline-flex items-center justify-center" title="Edit Data Siswa">
            <i class="fa-solid fa-ellipsis-vertical"></i>
          </button>
        </td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="10" class="p-6 text-center text-slate-400">Data siswa tidak ditemukan.</td></tr>`;

  renderPaginationControls("adminRekapPagination", "admin_rekap", allSiswa.length, page);
}

const REKAP_SISWA_PAGE_SIZE = 10;
const adminMonitorState = {
  page: 1,
  selectedSiswaId: "all"
};

function renderAdminRekapPagination(totalItems, currentPage) {
  const container = document.getElementById("adminRekapSiswaAbsenPagination");
  if (!container) return;
  const totalPages = Math.max(1, Math.ceil(totalItems / REKAP_SISWA_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * REKAP_SISWA_PAGE_SIZE + 1;
  const endIdx = Math.min(safePage * REKAP_SISWA_PAGE_SIZE, totalItems);

  container.innerHTML = `
    <span class="text-slate-500 font-medium">Menampilkan <strong>${startIdx}–${endIdx}</strong> dari <strong>${totalItems}</strong> siswa (10/hal)</span>
    <div class="inline-flex items-center gap-1.5">
      <button type="button" ${safePage <= 1 ? "disabled" : ""} onclick="changeAdminRekapSiswaAbsenPage(${safePage - 1})"
        class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-semibold text-slate-600 disabled:opacity-40 hover:bg-slate-100 transition">‹ Prev</button>
      <span class="px-2.5 py-1 rounded-lg bg-violet-50 text-violet-700 font-bold">Hal ${safePage}/${totalPages}</span>
      <button type="button" ${safePage >= totalPages ? "disabled" : ""} onclick="changeAdminRekapSiswaAbsenPage(${safePage + 1})"
        class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-semibold text-slate-600 disabled:opacity-40 hover:bg-slate-100 transition">Next ›</button>
    </div>
  `;
}

window.changeAdminRekapSiswaAbsenPage = function(newPage) {
  adminMonitorState.page = newPage;
  renderAdminAbsenTab();
};

window.selectAdminMonitorSiswa = function(siswaId) {
  adminMonitorState.selectedSiswaId = (adminMonitorState.selectedSiswaId === siswaId) ? "all" : siswaId;
  state.pageState.admin_absen = 1;
  renderAdminAbsenTab();
};

export function renderAdminAbsenTab() {
  const kelasFilter = document.getElementById("adminAbsenKelasFilter")?.value || "all";
  const sortBy = document.getElementById("adminAbsenSort")?.value || "date_desc";
  const searchLog = (document.getElementById("adminAbsenSearch")?.value || "").toLowerCase();
  const searchRekap = (document.getElementById("adminRekapSiswaAbsenSearch")?.value || "").toLowerCase();

  let allSiswa = Object.values(state.dbCache.users || {}).filter(u => u && u.role === "siswa");
  if (kelasFilter !== "all") allSiswa = allSiswa.filter(s => (s.kelas || "") === kelasFilter);

  const adminPeriodRange = resolveAbsenDateRange("admin");
  const periodEntries = Object.entries(state.dbCache.attendance || {}).filter(([attKey, a]) => {
    if (!a) return false;
    if (kelasFilter !== "all" && (a.kelas || "") !== kelasFilter) return false;
    return matchesAbsenDateFilter(a, attKey, "admin", adminPeriodRange);
  });

  // PANEL KIRI: Rekap per Siswa (10 data/halaman)
  const statsMap = {};
  allSiswa.forEach(s => {
    statsMap[s.id] = { masuk: 0, pulang: 0, izinSakit: 0, telat: 0 };
  });

  periodEntries.forEach(([, a]) => {
    const st = statsMap[a.siswaId];
    if (!st) return;
    const tipe = String(a.tipe || "");
    const statusWaktu = String(a.statusWaktu || "");
    if (tipe === "Masuk") st.masuk += 1;
    else if (tipe === "Pulang") st.pulang += 1;
    else if (["Izin", "Sakit", "Dispensasi"].includes(tipe)) st.izinSakit += 1;
    if (statusWaktu.toLowerCase().includes("telat")) st.telat += 1;
  });

  let filteredSiswa = allSiswa.slice().sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  if (searchRekap) {
    filteredSiswa = filteredSiswa.filter(s =>
      (s.name || "").toLowerCase().includes(searchRekap) ||
      (s.kelas || "").toLowerCase().includes(searchRekap) ||
      (s.tempat || "").toLowerCase().includes(searchRekap) ||
      (s.guru || "").toLowerCase().includes(searchRekap)
    );
  }

  const totalPages = Math.max(1, Math.ceil(filteredSiswa.length / REKAP_SISWA_PAGE_SIZE));
  if (adminMonitorState.page > totalPages) adminMonitorState.page = totalPages;
  const pagedSiswa = filteredSiswa.slice(
    (adminMonitorState.page - 1) * REKAP_SISWA_PAGE_SIZE,
    adminMonitorState.page * REKAP_SISWA_PAGE_SIZE
  );

  const rekapTbody = document.getElementById("adminRekapSiswaAbsenTable");
  if (rekapTbody) {
    rekapTbody.innerHTML = pagedSiswa.map(s => {
      const st = statsMap[s.id] || { masuk: 0, pulang: 0, izinSakit: 0, telat: 0 };
      const isSelected = adminMonitorState.selectedSiswaId === s.id;
      return `
        <tr onclick="selectAdminMonitorSiswa('${s.id}')" class="cursor-pointer transition ${isSelected ? 'bg-violet-50/90 ring-1 ring-inset ring-violet-300' : 'hover:bg-slate-50/80'}">
          <td class="py-3 pl-4 pr-2">
            <div class="flex items-center gap-2.5">
              <div class="w-8 h-8 rounded-full ${isSelected ? 'bg-violet-600 text-white' : 'bg-violet-100 text-violet-700'} font-bold text-[11px] flex items-center justify-center shrink-0">
                ${getInitials(s.name)}
              </div>
              <div class="min-w-0">
                <div class="font-bold text-slate-800 truncate">${s.name}</div>
                <div class="text-[11px] text-slate-400 truncate">${s.kelas || "-"} • ${s.tempat || "-"}</div>
              </div>
            </div>
          </td>
          <td class="py-3 px-2 text-center"><span class="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70">${st.masuk}</span></td>
          <td class="py-3 px-2 text-center"><span class="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200/70">${st.pulang}</span></td>
          <td class="py-3 px-2 text-center"><span class="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full text-[11px] font-bold ${st.izinSakit > 0 ? 'bg-rose-50 text-rose-700 border border-rose-200/70' : 'bg-slate-100 text-slate-400'}">${st.izinSakit}</span></td>
          <td class="py-3 px-2 text-center"><span class="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full text-[11px] font-bold ${st.telat > 0 ? 'bg-amber-50 text-amber-700 border border-amber-200/70' : 'bg-slate-100 text-slate-400'}">${st.telat}</span></td>
          <td class="py-3 pr-4 pl-2 text-right">${renderAttendanceProgressHTML(st.masuk)}</td>
        </tr>
      `;
    }).join("") || `<tr><td colspan="6" class="p-6 text-center text-slate-400">Data siswa tidak ditemukan.</td></tr>`;

    renderAdminRekapPagination(filteredSiswa.length, adminMonitorState.page);
  }

  // PANEL KANAN: Log Presensi Harian
  let logEntries = periodEntries;
  if (adminMonitorState.selectedSiswaId !== "all") {
    logEntries = logEntries.filter(([, a]) => a.siswaId === adminMonitorState.selectedSiswaId);
  }
  if (searchLog) {
    logEntries = logEntries.filter(([, a]) =>
      (a.nama || "").toLowerCase().includes(searchLog) ||
      (a.tempat || "").toLowerCase().includes(searchLog) ||
      (a.kelas || "").toLowerCase().includes(searchLog)
    );
  }

  updateAbsenPeriodBadge("admin", logEntries.length, adminPeriodRange);

  const badgeEl = document.getElementById("adminSelectedSiswaLogBadge");
  if (badgeEl) {
    if (adminMonitorState.selectedSiswaId !== "all") {
      const sObj = allSiswa.find(s => s.id === adminMonitorState.selectedSiswaId);
      badgeEl.classList.remove("hidden");
      badgeEl.classList.add("inline-flex");
      badgeEl.innerHTML = `<span>${sObj?.name || adminMonitorState.selectedSiswaId}</span> <button type="button" onclick="selectAdminMonitorSiswa('all')" class="hover:text-rose-600 font-extrabold">✕</button>`;
    } else {
      badgeEl.classList.add("hidden");
      badgeEl.classList.remove("inline-flex");
    }
  }

  if (sortBy === "date_desc") {
    logEntries.reverse();
  } else if (sortBy !== "date_asc") {
    logEntries.sort(([, a], [, b]) => {
      if (sortBy === "name_asc") return (a.nama || "").localeCompare(b.nama || "");
      if (sortBy === "tipe_asc") return (a.tipe || "").localeCompare(b.tipe || "");
      return 0;
    });
  }

  const page = state.pageState.admin_absen;
  const pagedLogs = logEntries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  document.getElementById("adminAbsenTabTable").innerHTML = pagedLogs.map(([attKey, a]) => `
    <tr class="hover:bg-slate-50/80 transition">
      <td class="py-3 pl-4 pr-2">
        <div class="font-bold text-slate-800 leading-snug">${a.nama || "-"}</div>
        <div class="text-[10px] text-slate-400">${a.kelas || "-"} • ${a.tempat || "-"}</div>
        <div class="text-[11px] font-semibold text-violet-700 mt-0.5">${a.waktu || "-"}</div>
      </td>
      <td class="py-3 px-2">${renderAbsenBadgeWithTimeStatus(a)}</td>
      <td class="py-3 px-2">${renderLocationCellHTML(a)}</td>
      <td class="py-3 pr-4 pl-2 text-center">${renderPhotoCellHTML(attKey, a)}</td>
    </tr>
  `).join("") || `<tr><td colspan="4" class="p-6 text-center text-slate-400">Tidak ada log presensi pada filter ini.</td></tr>`;

  renderPaginationControls("adminAbsenPagination", "admin_absen", logEntries.length, page);
}

export function renderAdminJurnalTab() {
  const search = (document.getElementById("adminJurnalSearch")?.value || "").toLowerCase();
  const kelasFilter = document.getElementById("adminJurnalKelasFilter")?.value || "all";
  const sortBy = document.getElementById("adminJurnalSort")?.value || "date_desc";

  let jurnalList = Object.values(state.dbCache.journals || {});
  if (kelasFilter !== "all") {
    jurnalList = jurnalList.filter(j => {
      const sObj = state.dbCache.users[`siswa_${j.siswaId}`] || {};
      return (sObj.kelas || "") === kelasFilter;
    });
  }
  if (search) {
    jurnalList = jurnalList.filter(j =>
      (j.siswaName || "").toLowerCase().includes(search) ||
      (j.tempat || "").toLowerCase().includes(search) ||
      (j.kegiatan || "").toLowerCase().includes(search)
    );
  }

  jurnalList.sort((a, b) => {
    if (sortBy === "date_desc") return (b.tanggal || "").localeCompare(a.tanggal || "");
    if (sortBy === "date_asc") return (a.tanggal || "").localeCompare(b.tanggal || "");
    if (sortBy === "name_asc") return (a.siswaName || "").localeCompare(b.siswaName || "");
    if (sortBy === "name_desc") return (b.siswaName || "").localeCompare(a.siswaName || "");
    if (sortBy === "kelas_asc") {
      const kA = state.dbCache.users[`siswa_${a.siswaId}`]?.kelas || "";
      const kB = state.dbCache.users[`siswa_${b.siswaId}`]?.kelas || "";
      return kA.localeCompare(kB) || (b.tanggal || "").localeCompare(a.tanggal || "");
    }
    if (sortBy === "tempat_asc") return (a.tempat || "").localeCompare(b.tempat || "") || (b.tanggal || "").localeCompare(a.tanggal || "");
    if (sortBy === "status_asc") return (a.statusGuru || "Menunggu").localeCompare(b.statusGuru || "Menunggu");
    return 0;
  });

  const page = state.pageState.admin_jurnal;
  const pagedList = jurnalList.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  document.getElementById("adminJurnalTabTable").innerHTML = pagedList.map(j => {
    const sObj = state.dbCache.users[`siswa_${j.siswaId}`] || {};
    return `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="p-3.5 pl-5 whitespace-nowrap font-semibold">${j.tanggal}</td>
        <td class="p-3.5">
          <div class="font-bold text-slate-800">${j.siswaName}</div>
          <div class="text-[11px] text-slate-400">${sObj.kelas || "-"}</div>
        </td>
        <td class="p-3.5 font-medium text-slate-700">${j.tempat || "-"}</td>
        <td class="p-3.5">
          <div class="text-slate-700">${j.kegiatan}</div>
          ${j.alat ? `<div class="text-[11px] text-slate-400">Alat: ${j.alat}</div>` : ""}
        </td>
        <td class="p-3.5 text-center">${renderJurnalPhotoCellHTML(j)}</td>
        <td class="p-3.5">${j.parafDudika ? '<span class="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700">✓ Diparaf</span>' : '<span class="text-slate-400">Belum</span>'}</td>
        <td class="p-3.5"><span class="px-2 py-0.5 rounded-lg text-[11px] font-bold ${j.statusGuru === 'Disetujui' ? 'bg-violet-50 text-violet-700' : 'bg-slate-100 text-slate-600'}">${j.statusGuru || 'Menunggu'}</span></td>
        <td class="p-3.5 pr-5 text-center whitespace-nowrap no-print">
          <div class="inline-flex gap-1.5">
            <button type="button" onclick="openEditJurnalModal('${j.id}')" class="bg-amber-500 hover:bg-amber-600 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold transition" title="Edit Jurnal">✎ Edit</button>
            <button type="button" onclick="deleteJurnalEntry('${j.id}')" class="bg-rose-600 hover:bg-rose-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold transition" title="Hapus Jurnal">🗑</button>
          </div>
        </td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="8" class="p-6 text-center text-slate-400">Belum ada data jurnal kegiatan.</td></tr>`;

  renderPaginationControls("adminJurnalPagination", "admin_jurnal", jurnalList.length, page);
}

export function renderAdminUsersTable() {
  const roleFilter = document.getElementById("adminFilterRole")?.value || "all";
  const sortBy = document.getElementById("adminUsersSort")?.value || "role_name";
  const search = (document.getElementById("adminUserSearch")?.value || "").toLowerCase();

  let entries = Object.entries(state.dbCache.users || {}).filter(([, u]) => u && u.id);
  if (roleFilter !== "all") entries = entries.filter(([, u]) => u.role === roleFilter);
  if (search) {
    entries = entries.filter(([, u]) =>
      (u.name || "").toLowerCase().includes(search) ||
      (u.id || "").toLowerCase().includes(search) ||
      (u.tempat || "").toLowerCase().includes(search)
    );
  }

  entries.sort(([, a], [, b]) => {
    if (sortBy === "role_name") return (a.role || "").localeCompare(b.role || "") || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "name_asc") return (a.name || "").localeCompare(b.name || "");
    if (sortBy === "name_desc") return (b.name || "").localeCompare(a.name || "");
    if (sortBy === "id_asc") return (a.id || "").localeCompare(b.id || "");
    if (sortBy === "tempat_asc") return (a.tempat || "").localeCompare(b.tempat || "") || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "online_desc") return Number(isUserOnline(b.role, b.id)) - Number(isUserOnline(a.role, a.id));
    return 0;
  });

  const page = state.pageState.admin_users;
  const pagedList = entries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  document.getElementById("adminUsersTable").innerHTML = pagedList.map(([key, u]) => {
    let ket = "-";
    if (u.role === "siswa") ket = `${u.kelas || "-"} • ${u.tempat || "-"}`;
    else if (u.role === "dudika") ket = `Instansi: ${u.tempat || "-"} ${u.pimpinan ? `• Pimpinan: ${u.pimpinan}` : ""}`;
    else if (u.role === "guru") ket = `Guru Pembimbing`;

    const isProtectedAdmin = (u.role === "admin" && u.id === "admin");
    const isChecked = state.selectedUserKeys.has(key);

    return `
      <tr class="hover:bg-slate-50/80 transition ${isChecked ? 'bg-violet-50/60' : ''}">
        <td class="p-3 text-center">
          ${isProtectedAdmin ? "" : `<input type="checkbox" ${isChecked ? "checked" : ""} onchange="toggleSelectUser('${key}', this.checked)" />`}
        </td>
        <td class="p-3">${getStatusBadgeHTML(u.role, u.id)}</td>
        <td class="p-3 uppercase font-bold text-[11px] text-slate-600">${u.role}</td>
        <td class="p-3 font-mono font-semibold">${u.id}</td>
        <td class="p-3 font-bold text-slate-800">${u.name || "-"}</td>
        <td class="p-3 text-slate-500">${ket}</td>
        <td class="p-3 font-mono font-bold text-rose-700">${u.pin || "1234"}</td>
        <td class="p-3 text-center whitespace-nowrap space-x-1">
          <button onclick="openAdminEditModal('${key}')" class="bg-amber-500 hover:bg-amber-600 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold">Edit</button>
          ${isProtectedAdmin ? "" : `<button onclick="deleteSingleUser('${key}')" class="bg-rose-600 hover:bg-rose-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold">Hapus</button>`}
        </td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="8" class="p-6 text-center text-slate-400">Tidak ada data akun ditemukan.</td></tr>`;

  updateSelectedCountUI();
  renderPaginationControls("adminUsersPagination", "admin_users", entries.length, page);
}

export function toggleSelectUser(key, checked) {
  if (checked) state.selectedUserKeys.add(key);
  else state.selectedUserKeys.delete(key);
  updateSelectedCountUI();
}

export function toggleSelectAllUsers(checked) {
  const roleFilter = document.getElementById("adminFilterRole")?.value || "all";
  const search = (document.getElementById("adminUserSearch")?.value || "").toLowerCase();
  const filteredEntries = Object.entries(state.dbCache.users || {}).filter(([, u]) => {
    if (!u || !u.id) return false;
    if (u.role === "admin" && u.id === "admin") return false;
    if (roleFilter !== "all" && u.role !== roleFilter) return false;
    if (search && !(u.name || "").toLowerCase().includes(search) && !(u.id || "").toLowerCase().includes(search)) return false;
    return true;
  });

  if (checked) filteredEntries.forEach(([key]) => state.selectedUserKeys.add(key));
  else filteredEntries.forEach(([key]) => state.selectedUserKeys.delete(key));
  renderAdminUsersTable();
}

function updateSelectedCountUI() {
  const btn = document.getElementById("btnDeleteSelected");
  const countSpan = document.getElementById("selectedCount");
  if (!btn || !countSpan) return;
  countSpan.textContent = state.selectedUserKeys.size;
  btn.classList.toggle("hidden", state.selectedUserKeys.size === 0);
}

export async function deleteSingleUser(key, syncCallback) {
  const u = state.dbCache.users[key];
  if (!u) return;
  if (u.role === "admin" && u.id === "admin") {
    showPopupAlert("Akses Ditolak", "Akun Admin utama tidak dapat dihapus.", "error");
    return;
  }

  const confirmed = await showPopupConfirm("Hapus Akun Pengguna?", `Yakin ingin menghapus akun "${u.name}" (${u.role.toUpperCase()} - ${u.id})?`);
  if (!confirmed) return;

  await dbDelete(`users/${key}`);
  await dbDelete(`presence/${key}`);
  if (u.role === "siswa") {
    await dbDelete(`grades/${u.id}`);
    await dbDelete(`reports/${u.id}`);
    await dbDelete(`reportsMeta/${u.id}`);
  }
  invalidateUsersCache();
  state.selectedUserKeys.delete(key);
  showPopupAlert("Berhasil Dihapus", `Akun "${u.name}" telah dihapus.`, "success");
  if (syncCallback) await syncCallback(true);
}

export async function deleteSelectedUsers(syncCallback) {
  if (state.selectedUserKeys.size === 0) return;
  const confirmed = await showPopupConfirm("Hapus Akun Terpilih?", `Anda akan menghapus ${state.selectedUserKeys.size} akun pengguna terpilih secara permanen.`);
  if (!confirmed) return;

  const userPatch = {};
  const presencePatch = {};
  for (const key of state.selectedUserKeys) {
    const u = state.dbCache.users[key];
    userPatch[key] = null;
    presencePatch[key] = null;
    if (u && u.role === "siswa") {
      await dbDelete(`grades/${u.id}`);
      await dbDelete(`reports/${u.id}`);
      await dbDelete(`reportsMeta/${u.id}`);
    }
  }
  await dbPatch("users", userPatch);
  await dbPatch("presence", presencePatch);
  invalidateUsersCache();
  state.selectedUserKeys.clear();
  showPopupAlert("Hapus Massal Berhasil", "Semua akun yang dipilih telah berhasil dihapus.", "success");
  if (syncCallback) await syncCallback(true);
}

export async function bulkDeleteByCategory(category, syncCallback) {
  const labels = {
    siswa: "SEMUA DATA SISWA PKL",
    guru: "SEMUA DATA GURU PEMBIMBING",
    dudika: "SEMUA DATA PEMBIMBING DUDIKA",
    all: "SELURUH DATABASE (Siswa, Guru, DUDIKA, Jurnal, Absensi, Laporan & Nilai)"
  };
  const confirmed = await showPopupConfirm("Konfirmasi Penghapusan Massal", `PERINGATAN: Anda akan menghapus ${labels[category]}!
Lanjutkan?`);
  if (!confirmed) return;

  if (category === "all") {
    const adminMain = state.dbCache.users["admin_admin"] || { id: "admin", role: "admin", name: "Pokja PKL SMKN 1 Parittiga", pin: "1234" };
    await dbPut("users", { admin_admin: adminMain });
    await dbPut("journals", {});
    await dbPut("attendance", {});
    await dbPut("grades", {});
    await dbPut("reports", {});
    await dbPut("reportsMeta", {});
    await dbPut("presence", {});
  } else {
    const userPatch = {};
    const presencePatch = {};
    for (const [key, u] of Object.entries(state.dbCache.users || {})) {
      if (u && u.role === category) {
        userPatch[key] = null;
        presencePatch[key] = null;
        if (category === "siswa") {
          await dbDelete(`grades/${u.id}`);
          await dbDelete(`reports/${u.id}`);
          await dbDelete(`reportsMeta/${u.id}`);
        }
      }
    }
    if (Object.keys(userPatch).length > 0) {
      await dbPatch("users", userPatch);
      await dbPatch("presence", presencePatch);
    }
  }

  invalidateUsersCache();
  state.selectedUserKeys.clear();
  showPopupAlert("Pembersihan Data Selesai", "Data kategori terpilih telah berhasil dihapus.", "success");
  if (syncCallback) await syncCallback(true);
}

export function openAdminEditModal(key) {
  const u = state.dbCache.users[key];
  if (!u) return;

  populateAllKelasDropdowns();
  refreshDynamicDropdowns();

  document.getElementById("admEditKey").value = key;
  document.getElementById("admEditRole").value = u.role;
  document.getElementById("admEditId").value = u.id;
  document.getElementById("admEditName").value = u.name || "";
  document.getElementById("admEditPhone").value = u.phone || "";
  document.getElementById("admEditPin").value = u.pin || "1234";

  const isSiswa = u.role === "siswa";
  const isDudika = u.role === "dudika";
  document.getElementById("admEditSiswaExtra").classList.toggle("hidden", !isSiswa);
  document.getElementById("admEditDudikaExtra").classList.toggle("hidden", !isDudika);

  if (isSiswa) {
    document.getElementById("admEditNis").value = u.nis || "";
    if (u.kelas) document.getElementById("admEditKelas").value = u.kelas;
    document.getElementById("admEditTempat").value = u.tempat || "";
    document.getElementById("admEditLokasi").value = u.lokasi || "";
    const admGuruSelect = document.getElementById("admEditGuru");
    if (u.guru) {
      const hasOpt = Array.from(admGuruSelect.options).some(o => o.value === u.guru);
      if (!hasOpt) {
        const opt = document.createElement("option");
        opt.value = u.guru;
        opt.textContent = u.guru;
        admGuruSelect.appendChild(opt);
      }
      admGuruSelect.value = u.guru;
    }
    const usedChanges = Number(u.guruChangeCount || 0);
    document.getElementById("admEditGuruCountText").textContent = `Kuota ubah guru siswa: ${usedChanges}/${MAX_GURU_CHANGES}`;
    document.getElementById("admResetGuruQuota").checked = false;
  }

  if (isDudika) {
    document.getElementById("admEditInstansi").value = u.tempat || "";
    document.getElementById("admEditPimpinan").value = u.pimpinan || getPimpinanByTempat(u.tempat) || "";
    document.getElementById("admEditJabatan").value = u.jabatan || "";
  }
  document.getElementById("adminEditUserModal").classList.remove("hidden");
}

export function closeAdminEditModal() {
  document.getElementById("adminEditUserModal").classList.add("hidden");
}

export async function handleAdminSaveUser(e, syncCallback) {
  e.preventDefault();
  const key = document.getElementById("admEditKey").value;
  const u = state.dbCache.users[key];
  if (!u) return;

  u.name = document.getElementById("admEditName").value.trim();
  u.phone = document.getElementById("admEditPhone").value.trim();
  u.pin = document.getElementById("admEditPin").value.trim();

  if (u.role === "siswa") {
    u.nis = document.getElementById("admEditNis").value.trim();
    u.kelas = document.getElementById("admEditKelas").value;
    u.tempat = document.getElementById("admEditTempat").value.trim();
    u.lokasi = document.getElementById("admEditLokasi").value.trim();
    u.guru = document.getElementById("admEditGuru").value;
    if (document.getElementById("admResetGuruQuota").checked) {
      u.guruChangeCount = 0;
    }
  } else if (u.role === "dudika") {
    u.tempat = document.getElementById("admEditInstansi").value.trim();
    u.pimpinan = document.getElementById("admEditPimpinan").value.trim();
    u.jabatan = document.getElementById("admEditJabatan").value.trim();
  }

  await dbPut(`users/${key}`, u);
  invalidateUsersCache();
  closeAdminEditModal();
  showPopupAlert("Berhasil Diperbarui", `Data pengguna "${u.name}" telah disimpan.`, "success");
  if (syncCallback) await syncCallback(true);
}

// =========================================================================
// EKSPOR EXCEL (.XLSX)
// =========================================================================
export function exportRekapNilaiXLSX() {
  if (!state.currentUser) return;
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  let targetSiswa = allUsers.filter(u => u.role === "siswa");

  if (state.currentUser.role === "guru") targetSiswa = targetSiswa.filter(s => s.guru === state.currentUser.name);
  else if (state.currentUser.role === "dudika") targetSiswa = targetSiswa.filter(s => s.tempat === state.currentUser.tempat);

  targetSiswa.sort((a, b) => (a.kelas || "").localeCompare(b.kelas || "") || (a.name || "").localeCompare(b.name || ""));

  const rows = [
    ["No", "NISN", "Nama Siswa", "Kelas", "Tempat PKL", "Pimpinan DUDIKA", "Pembimbing DUDIKA", "Guru Pembimbing", "Hari Masuk", "Jurnal Disetujui", "Status PDF", "Softskill", "POS & K3LH", "Komp. Teknis", "Alur Bisnis", "Rata-rata DUDIKA (60%)", "Catatan DUDIKA", "Nilai Guru (40%)", "Nilai Akhir PKL"]
  ];

  const allAtt = Object.values(state.dbCache.attendance || {});
  const allJrn = Object.values(state.dbCache.journals || {});

  targetSiswa.forEach((s, idx) => {
    const g = state.dbCache.grades[s.id] || {};
    const hadir = allAtt.filter(a => a.siswaId === s.id && a.tipe === "Masuk").length;
    const jOk = allJrn.filter(j => j.siswaId === s.id && j.statusGuru === "Disetujui").length;
    const hasPdf = state.dbCache.reportsMeta[s.id]?.fileName ? "Sudah Unggah" : "Belum";
    const nD = g.dudikaAvg ?? "";
    const nG = g.guruScore ?? "";
    const nA = (nD !== "" && nG !== "") ? Number(((nD * 0.6) + (nG * 0.4)).toFixed(2)) : "";

    rows.push([
      idx + 1, s.id, s.name, s.kelas || "-", s.tempat || "-",
      getPimpinanByTempat(s.tempat) || "-", getPembimbingDudikaByTempat(s.tempat) || "-",
      s.guru || "-", hadir, jOk, hasPdf,
      g.softskill ?? "", g.posK3lh ?? "", g.teknis ?? "", g.alurBisnis ?? "",
      nD, g.catatanDudika || "", nG, nA
    ]);
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  downloadWorkbookXLSX({ "Rekap_Nilai_PKL": rows }, `Rekap_Nilai_PKL_${state.currentUser.role.toUpperCase()}_${dateTag}.xlsx`);
}

export function exportRekapAbsensiXLSX() {
  if (!state.currentUser) return;
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  let targetEntries = Object.entries(state.dbCache.attendance || {});
  let activePrefix = "";

  if (state.currentUser.role === "siswa") {
    activePrefix = "siswa";
    targetEntries = targetEntries.filter(([, a]) => a.siswaId === state.currentUser.id);
  } else if (state.currentUser.role === "guru") {
    activePrefix = "guru";
    const mySiswaIds = new Set(allUsers.filter(u => u.role === "siswa" && u.guru === state.currentUser.name).map(s => s.id));
    const selectedSiswa = document.getElementById("guruFilterAbsenSiswa")?.value || "all";
    targetEntries = targetEntries.filter(([, a]) => mySiswaIds.has(a.siswaId));
    if (selectedSiswa !== "all") targetEntries = targetEntries.filter(([, a]) => a.siswaId === selectedSiswa);
  } else if (state.currentUser.role === "dudika") {
    activePrefix = "dudika";
    const mySiswaIds = new Set(allUsers.filter(u => u.role === "siswa" && u.tempat === state.currentUser.tempat).map(s => s.id));
    const selectedSiswa = document.getElementById("dudikaFilterAbsenSiswa")?.value || "all";
    targetEntries = targetEntries.filter(([, a]) => mySiswaIds.has(a.siswaId));
    if (selectedSiswa !== "all") targetEntries = targetEntries.filter(([, a]) => a.siswaId === selectedSiswa);
  } else if (state.currentUser.role === "admin") {
    activePrefix = "admin";
    const kelasFilter = document.getElementById("adminAbsenKelasFilter")?.value || "all";
    if (kelasFilter !== "all") targetEntries = targetEntries.filter(([, a]) => (a.kelas || "") === kelasFilter);
  }

  let periodRange = { mode: "all", start: "", end: "", label: "Semua Data", fileTag: "Semua" };
  if (activePrefix) {
    periodRange = resolveAbsenDateRange(activePrefix);
    targetEntries = targetEntries.filter(([attKey, a]) => matchesAbsenDateFilter(a, attKey, activePrefix, periodRange));
  }

  const rows = [
    ["No", "NISN", "Nama Siswa", "Kelas", "Tempat PKL", "Pimpinan DUDIKA", "Pembimbing DUDIKA", "Guru Pembimbing", "Presensi", "Status Waktu", "Tanggal & Waktu", "Metode", "Koordinat GPS", "Keterangan", "Foto Bukti"]
  ];

  targetEntries.forEach(([, a], idx) => {
    const gpsStr = (a.lat != null && a.lng != null) ? `${a.lat}, ${a.lng}` : "-";
    rows.push([
      idx + 1, a.siswaId || "-", a.nama || "-", a.kelas || "-",
      a.tempat || "-", getPimpinanByTempat(a.tempat) || "-", getPembimbingDudikaByTempat(a.tempat) || "-",
      a.guru || "-", a.tipe || "-", a.statusWaktu || "Tepat Waktu", a.waktu || "-",
      a.metode || "GPS Real-Time", gpsStr, a.catatanSusulan || "-", a.photoData ? "Ada Foto" : "Tidak Ada"
    ]);
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  const periodSuffix = periodRange.mode !== "all" ? `_${periodRange.fileTag}` : "";
  downloadWorkbookXLSX({ "Rekap_Absensi_PKL": rows }, `Rekap_Absensi_PKL_${state.currentUser.role.toUpperCase()}${periodSuffix}_${dateTag}.xlsx`);
}

export function exportRekapJurnalXLSX() {
  if (!state.currentUser) return;
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  let targetJournals = Object.values(state.dbCache.journals || {});

  if (state.currentUser.role === "siswa") {
    targetJournals = targetJournals.filter(j => j.siswaId === state.currentUser.id);
  } else if (state.currentUser.role === "guru") {
    const mySiswaIds = new Set(allUsers.filter(u => u.role === "siswa" && u.guru === state.currentUser.name).map(s => s.id));
    const selectedSiswa = document.getElementById("guruFilterJurnalSiswa")?.value || "all";
    targetJournals = targetJournals.filter(j => mySiswaIds.has(j.siswaId));
    if (selectedSiswa !== "all") targetJournals = targetJournals.filter(j => j.siswaId === selectedSiswa);
  } else if (state.currentUser.role === "dudika") {
    const mySiswaIds = new Set(allUsers.filter(u => u.role === "siswa" && u.tempat === state.currentUser.tempat).map(s => s.id));
    const selectedSiswa = document.getElementById("dudikaFilterJurnalSiswa")?.value || "all";
    targetJournals = targetJournals.filter(j => mySiswaIds.has(j.siswaId));
    if (selectedSiswa !== "all") targetJournals = targetJournals.filter(j => j.siswaId === selectedSiswa);
  }

  targetJournals.sort((a, b) => (a.tanggal || "").localeCompare(b.tanggal || ""));

  const rows = [
    ["No", "Tanggal", "NISN", "Nama Siswa", "Kelas", "Tempat PKL", "Pimpinan DUDIKA", "Pembimbing DUDIKA", "Guru Pembimbing", "Uraian Kegiatan", "Alat / Software", "Foto Dokumentasi", "Paraf DUDIKA", "Status Guru", "Catatan Guru"]
  ];

  targetJournals.forEach((j, idx) => {
    const sObj = state.dbCache.users[`siswa_${j.siswaId}`] || {};
    rows.push([
      idx + 1, j.tanggal || "-", j.siswaId || "-", j.siswaName || "-",
      sObj.kelas || "-", j.tempat || "-", getPimpinanByTempat(j.tempat) || "-", getPembimbingDudikaByTempat(j.tempat) || "-",
      j.guru || sObj.guru || "-", j.kegiatan || "-", j.alat || "-", j.photoData ? "Ada Foto" : "-",
      j.parafDudika ? "Sudah Diparaf" : "Belum", j.statusGuru || "Menunggu", j.catatanGuru || "-"
    ]);
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  downloadWorkbookXLSX({ "Rekap_Jurnal_PKL": rows }, `Rekap_Jurnal_PKL_${state.currentUser.role.toUpperCase()}_${dateTag}.xlsx`);
}

export function exportRekapPenggunaXLSX() {
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const siswaRows = [["No", "NISN", "Nama Siswa", "Kelas", "Tempat PKL", "Pimpinan DUDIKA", "Pembimbing DUDIKA", "Guru Pembimbing", "No HP", "PIN"]];
  allUsers.filter(u => u.role === "siswa").forEach((u, i) => {
    siswaRows.push([i + 1, u.id, u.name || "-", u.kelas || "-", u.tempat || "-", getPimpinanByTempat(u.tempat) || "-", getPembimbingDudikaByTempat(u.tempat) || "-", u.guru || "-", u.phone || "-", u.pin || "1234"]);
  });

  const guruRows = [["No", "ID Guru", "Nama Guru Pembimbing", "No HP", "PIN"]];
  allUsers.filter(u => u.role === "guru").forEach((u, i) => {
    guruRows.push([i + 1, u.id, u.name || "-", u.phone || "-", u.pin || "1234"]);
  });

  const dudikaRows = [["No", "ID DUDIKA", "Nama Pembimbing", "Instansi / Tempat PKL", "Nama Pimpinan", "Jabatan", "No HP", "PIN"]];
  allUsers.filter(u => u.role === "dudika").forEach((u, i) => {
    dudikaRows.push([i + 1, u.id, u.name || "-", u.tempat || "-", u.pimpinan || "-", u.jabatan || "-", u.phone || "-", u.pin || "1234"]);
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  downloadWorkbookXLSX({
    "Data_Siswa": siswaRows,
    "Data_Guru": guruRows,
    "Data_DUDIKA": dudikaRows
  }, `Rekap_Pengguna_EPKL_${dateTag}.xlsx`);
}
