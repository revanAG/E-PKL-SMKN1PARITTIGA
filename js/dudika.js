// =========================================================================
// MODUL PEMBIMBING DUDIKA: DATA PIMPINAN, PENILAIAN 4 KOMPONEN & PARAF JURNAL
// =========================================================================
import { PAGE_SIZE, state } from './config.js';
import { dbPut, dbPatch, invalidateUsersCache, isUserOnline } from './firebase.js';
import { getPimpinanByTempat, saveUserSession } from './auth.js';
import {
  getInitials, showPopupAlert, showPopupConfirm,
  renderPaginationControls, renderAbsenBadgeWithTimeStatus, renderLocationCellHTML,
  renderPhotoCellHTML, renderJurnalPhotoCellHTML, renderAttendanceProgressHTML,
  renderGradePillHTML, renderReportActionCell, resolveAbsenDateRange,
  matchesAbsenDateFilter, updateAbsenPeriodBadge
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

export function renderDudika() {
  const u = state.currentUser;
  if (!u) return;

  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const mySiswa = allUsers.filter(x => x.role === "siswa" && x.tempat === u.tempat);

  const onlineCount = mySiswa.filter(s => isUserOnline("siswa", s.id)).length;
  const pdfCount = mySiswa.filter(s => state.dbCache.reportsMeta[s.id]?.fileName).length;
  const gradedCount = mySiswa.filter(s => state.dbCache.grades[s.id]?.dudikaAvg != null).length;

  document.getElementById("dudikaStatTotalSiswa").textContent = mySiswa.length;
  document.getElementById("dudikaStatOnlineSiswa").textContent = onlineCount;
  document.getElementById("dudikaStatPdfCount").textContent = pdfCount;
  document.getElementById("dudikaStatPdfSub").textContent = `Dari ${mySiswa.length} siswa`;
  document.getElementById("dudikaStatGradedCount").textContent = gradedCount;
  document.getElementById("dudikaStatGradedSub").textContent = `Dari ${mySiswa.length} siswa`;

  const badgeDudika = document.getElementById("badgeDudikaCount");
  if (badgeDudika) badgeDudika.textContent = mySiswa.length;
  const badgeDudikaGraded = document.getElementById("badgeDudikaGradedCount");
  if (badgeDudikaGraded) badgeDudikaGraded.textContent = `${gradedCount}/${mySiswa.length}`;

  const currentPimpinan = u.pimpinan || getPimpinanByTempat(u.tempat) || "";
  const bannerEl = document.getElementById("dudikaPimpinanBanner");
  if (bannerEl) {
    bannerEl.textContent = currentPimpinan
      ? `Pimpinan DUDIKA Tercatat: ${currentPimpinan}`
      : `⚠ Nama Pimpinan DUDIKA belum diisi. Silakan lengkapi pada form di bawah.`;
  }
  const inpPimpinan = document.getElementById("dudikaInputPimpinan");
  const inpPembimbing = document.getElementById("dudikaInputPembimbing");
  const inpJabatan = document.getElementById("dudikaInputJabatan");
  if (inpPimpinan && document.activeElement !== inpPimpinan) inpPimpinan.value = currentPimpinan;
  if (inpPembimbing && document.activeElement !== inpPembimbing) inpPembimbing.value = u.name || "";
  if (inpJabatan && document.activeElement !== inpJabatan) inpJabatan.value = u.jabatan || "";

  const selectEl = document.getElementById("dudikaSelectSiswa");
  if (selectEl) {
    const prevSelected = selectEl.value;
    selectEl.innerHTML = mySiswa.map(s => `<option value="${s.id}">${s.name} (${s.kelas || "-"})</option>`).join("");
    if (prevSelected && mySiswa.some(s => s.id === prevSelected)) selectEl.value = prevSelected;
    prefillDudikaGradeForm();
  }

  const siswaFilterOpts = `<option value="all">Semua Siswa Instansi (${mySiswa.length})</option>` +
    mySiswa.slice().sort((a, b) => (a.name || "").localeCompare(b.name || "")).map(s => `<option value="${s.id}">${s.name} (${s.kelas || "-"})</option>`).join("");

  const filterAbsenEl = document.getElementById("dudikaFilterAbsenSiswa");
  if (filterAbsenEl) {
    const prevAbsen = filterAbsenEl.value || "all";
    filterAbsenEl.innerHTML = siswaFilterOpts;
    filterAbsenEl.value = prevAbsen;
  }

  const filterJurnalEl = document.getElementById("dudikaFilterJurnalSiswa");
  if (filterJurnalEl) {
    const prevJurnal = filterJurnalEl.value || "all";
    filterJurnalEl.innerHTML = siswaFilterOpts;
    filterJurnalEl.value = prevJurnal;
  }

  renderDudikaSiswaTable();
  renderDudikaPenilaianTable();
  renderDudikaAbsensi();
  renderDudikaJurnalTab();
}

export async function submitDataPimpinanDudika(e, syncCallback, rebuildNavCallback) {
  e.preventDefault();
  const u = state.currentUser;
  if (!u || u.role !== "dudika") return;

  const pimpinan = document.getElementById("dudikaInputPimpinan").value.trim();
  const pembimbing = document.getElementById("dudikaInputPembimbing").value.trim();
  const jabatan = document.getElementById("dudikaInputJabatan").value.trim();

  u.pimpinan = pimpinan;
  u.name = pembimbing;
  u.jabatan = jabatan;

  await dbPut(`users/${u.role}_${u.id}`, u);
  invalidateUsersCache();
  saveUserSession(u);
  if (rebuildNavCallback) rebuildNavCallback();

  showPopupAlert("Data Pimpinan Tersimpan", "Data Pimpinan & Pembimbing DUDIKA berhasil diperbarui.", "success");
  if (syncCallback) await syncCallback(true);
}

export function renderDudikaSiswaTable() {
  const u = state.currentUser;
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const search = (document.getElementById("dudikaSiswaSearch")?.value || "").toLowerCase();
  const sortBy = document.getElementById("dudikaSiswaSort")?.value || "name_asc";

  let mySiswa = allUsers.filter(x => x.role === "siswa" && x.tempat === u.tempat);
  if (search) {
    mySiswa = mySiswa.filter(s =>
      (s.name || "").toLowerCase().includes(search) ||
      (s.kelas || "").toLowerCase().includes(search) ||
      (s.guru || "").toLowerCase().includes(search)
    );
  }

  mySiswa.sort((a, b) => {
    if (sortBy === "name_asc") return (a.name || "").localeCompare(b.name || "");
    if (sortBy === "name_desc") return (b.name || "").localeCompare(a.name || "");
    if (sortBy === "kelas_asc") return (a.kelas || "").localeCompare(b.kelas || "") || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "guru_asc") return (a.guru || "").localeCompare(b.guru || "") || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "online_desc") return Number(isUserOnline("siswa", b.id)) - Number(isUserOnline("siswa", a.id));
    if (sortBy === "nilai_dudika_desc") return (state.dbCache.grades[b.id]?.dudikaAvg ?? -1) - (state.dbCache.grades[a.id]?.dudikaAvg ?? -1);
    return 0;
  });

  const infoEl = document.getElementById("dudikaFilteredInfo");
  if (infoEl) infoEl.textContent = `${mySiswa.length} Siswa`;

  const page = state.pageState.dudika_siswa;
  const pagedList = mySiswa.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  document.getElementById("dudikaSiswaListTable").innerHTML = pagedList.map(s => {
    const g = state.dbCache.grades[s.id] || {};
    const hadirCount = Object.values(state.dbCache.attendance || {}).filter(a => a.siswaId === s.id && a.tipe === "Masuk").length;
    return `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="py-3.5 pl-5 pr-3">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-full bg-amber-100 text-amber-800 font-bold text-xs flex items-center justify-center shrink-0">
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
        <td class="py-3.5 px-3 font-medium text-slate-700">${s.guru || "-"}</td>
        <td class="py-3.5 px-3">${renderAttendanceProgressHTML(hadirCount)}</td>
        <td class="py-3.5 px-3 text-center">${renderReportActionCell(s.id)}</td>
        <td class="py-3.5 pr-5 px-3 text-center">${renderGradePillHTML(g.dudikaAvg ?? "-")}</td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="6" class="p-6 text-center text-slate-400">Belum ada siswa PKL di instansi Anda.</td></tr>`;

  renderPaginationControls("dudikaSiswaPagination", "dudika_siswa", mySiswa.length, page);
}

export function prefillDudikaGradeForm() {
  const siswaId = document.getElementById("dudikaSelectSiswa")?.value;
  if (!siswaId) return;
  const g = state.dbCache.grades[siswaId] || {};
  document.getElementById("nSoftskill").value = g.softskill ?? "";
  document.getElementById("nPosK3lh").value = g.posK3lh ?? "";
  document.getElementById("nTeknis").value = g.teknis ?? "";
  document.getElementById("nAlurBisnis").value = g.alurBisnis ?? "";
  document.getElementById("nCatatanDudika").value = g.catatanDudika || "";
}

export function selectSiswaForDudikaGrade(siswaId) {
  const selectEl = document.getElementById("dudikaSelectSiswa");
  if (selectEl) {
    selectEl.value = siswaId;
    prefillDudikaGradeForm();
    document.getElementById("nSoftskill")?.focus();
  }
}

export async function submitNilaiDudika(e, syncCallback) {
  e.preventDefault();
  const siswaId = document.getElementById("dudikaSelectSiswa").value;
  const softskill = Number(document.getElementById("nSoftskill").value);
  const posK3lh = Number(document.getElementById("nPosK3lh").value);
  const teknis = Number(document.getElementById("nTeknis").value);
  const alurBisnis = Number(document.getElementById("nAlurBisnis").value);
  const catatanDudika = document.getElementById("nCatatanDudika").value.trim();

  const dudikaAvg = Number(((softskill + posK3lh + teknis + alurBisnis) / 4).toFixed(2));
  await dbPatch(`grades/${siswaId}`, {
    softskill, posK3lh, teknis, alurBisnis, dudikaAvg, catatanDudika
  });

  showPopupAlert("Nilai DUDIKA Tersimpan", `Rata-rata kompetensi kerja nyata (${dudikaAvg}) berhasil disimpan.`, "success");
  if (syncCallback) await syncCallback(true);
}

export function renderDudikaPenilaianTable() {
  const u = state.currentUser;
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const search = (document.getElementById("dudikaPenilaianSearch")?.value || "").toLowerCase();
  let list = allUsers.filter(x => x.role === "siswa" && x.tempat === u.tempat);

  if (search) {
    list = list.filter(s =>
      (s.name || "").toLowerCase().includes(search) ||
      (s.kelas || "").toLowerCase().includes(search)
    );
  }
  list.sort((a, b) => (a.name || "").localeCompare(b.name || ""));

  const page = state.pageState.dudika_penilaian;
  const pagedList = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const tbody = document.getElementById("dudikaPenilaianTable");
  if (!tbody) return;

  tbody.innerHTML = pagedList.map(s => {
    const g = state.dbCache.grades[s.id] || {};
    const isGraded = g.dudikaAvg != null;
    return `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="py-3.5 pl-5 pr-3 font-bold text-slate-800">${s.name}</td>
        <td class="py-3.5 px-3"><span class="px-2.5 py-0.5 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-600">${s.kelas || "-"}</span></td>
        <td class="py-3.5 px-3 text-center font-semibold">${g.softskill ?? "-"}</td>
        <td class="py-3.5 px-3 text-center font-semibold">${g.posK3lh ?? "-"}</td>
        <td class="py-3.5 px-3 text-center font-semibold">${g.teknis ?? "-"}</td>
        <td class="py-3.5 px-3 text-center font-semibold">${g.alurBisnis ?? "-"}</td>
        <td class="py-3.5 px-3 text-center">${renderGradePillHTML(g.dudikaAvg ?? "-")}</td>
        <td class="py-3.5 px-3 text-slate-500 italic max-w-xs truncate">${g.catatanDudika || "-"}</td>
        <td class="py-3.5 pr-5 px-3 text-center">
          <button type="button" onclick="selectSiswaForDudikaGrade('${s.id}')" class="${isGraded ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200/80' : 'bg-violet-600 hover:bg-violet-700 text-white'} font-bold text-[11px] px-3 py-1 rounded-lg transition">
            ${isGraded ? '✎ Edit' : '+ Input'}
          </button>
        </td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="9" class="p-6 text-center text-slate-400">Tidak ada siswa PKL yang cocok.</td></tr>`;

  renderPaginationControls("dudikaPenilaianPagination", "dudika_penilaian", list.length, page);
}

const REKAP_SISWA_PAGE_SIZE = 10;
const dudikaMonitorState = {
  page: 1,
  selectedSiswaId: "all"
};

function renderDudikaRekapPagination(totalItems, currentPage) {
  const container = document.getElementById("dudikaRekapSiswaAbsenPagination");
  if (!container) return;
  const totalPages = Math.max(1, Math.ceil(totalItems / REKAP_SISWA_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * REKAP_SISWA_PAGE_SIZE + 1;
  const endIdx = Math.min(safePage * REKAP_SISWA_PAGE_SIZE, totalItems);

  container.innerHTML = `
    <span class="text-slate-500 font-medium">Menampilkan <strong>${startIdx}–${endIdx}</strong> dari <strong>${totalItems}</strong> siswa (10/hal)</span>
    <div class="inline-flex items-center gap-1.5">
      <button type="button" ${safePage <= 1 ? "disabled" : ""} onclick="changeDudikaRekapSiswaAbsenPage(${safePage - 1})"
        class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-semibold text-slate-600 disabled:opacity-40 hover:bg-slate-100 transition">‹ Prev</button>
      <span class="px-2.5 py-1 rounded-lg bg-violet-50 text-violet-700 font-bold">Hal ${safePage}/${totalPages}</span>
      <button type="button" ${safePage >= totalPages ? "disabled" : ""} onclick="changeDudikaRekapSiswaAbsenPage(${safePage + 1})"
        class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-semibold text-slate-600 disabled:opacity-40 hover:bg-slate-100 transition">Next ›</button>
    </div>
  `;
}

window.changeDudikaRekapSiswaAbsenPage = function(newPage) {
  dudikaMonitorState.page = newPage;
  renderDudikaAbsensi();
};

window.selectDudikaMonitorSiswa = function(siswaId) {
  dudikaMonitorState.selectedSiswaId = (dudikaMonitorState.selectedSiswaId === siswaId) ? "all" : siswaId;
  const filterSelect = document.getElementById("dudikaFilterAbsenSiswa");
  if (filterSelect) filterSelect.value = dudikaMonitorState.selectedSiswaId;
  state.pageState.dudika_absen = 1;
  renderDudikaAbsensi();
};

export function renderDudikaAbsensi() {
  const u = state.currentUser;
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const mySiswa = allUsers.filter(x => x.role === "siswa" && x.tempat === u.tempat);
  const mySiswaIds = new Set(mySiswa.map(s => s.id));

  const selectedSiswa = document.getElementById("dudikaFilterAbsenSiswa")?.value || "all";
  dudikaMonitorState.selectedSiswaId = selectedSiswa;
  const sortBy = document.getElementById("dudikaAbsenSort")?.value || "date_desc";
  const searchLog = (document.getElementById("dudikaAbsenSearch")?.value || "").toLowerCase();
  const searchRekap = (document.getElementById("dudikaRekapSiswaAbsenSearch")?.value || "").toLowerCase();

  const dudikaPeriodRange = resolveAbsenDateRange("dudika");
  const periodEntries = Object.entries(state.dbCache.attendance || {}).filter(([attKey, a]) =>
    mySiswaIds.has(a.siswaId) && matchesAbsenDateFilter(a, attKey, "dudika", dudikaPeriodRange)
  );

  // PANEL KIRI: Rekap per Siswa (10 data/halaman)
  const statsMap = {};
  mySiswa.forEach(s => {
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

  let filteredSiswa = mySiswa.slice().sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  if (searchRekap) {
    filteredSiswa = filteredSiswa.filter(s =>
      (s.name || "").toLowerCase().includes(searchRekap) ||
      (s.kelas || "").toLowerCase().includes(searchRekap)
    );
  }

  const totalPages = Math.max(1, Math.ceil(filteredSiswa.length / REKAP_SISWA_PAGE_SIZE));
  if (dudikaMonitorState.page > totalPages) dudikaMonitorState.page = totalPages;
  const pagedSiswa = filteredSiswa.slice(
    (dudikaMonitorState.page - 1) * REKAP_SISWA_PAGE_SIZE,
    dudikaMonitorState.page * REKAP_SISWA_PAGE_SIZE
  );

  const rekapTbody = document.getElementById("dudikaRekapSiswaAbsenTable");
  if (rekapTbody) {
    rekapTbody.innerHTML = pagedSiswa.map(s => {
      const st = statsMap[s.id] || { masuk: 0, pulang: 0, izinSakit: 0, telat: 0 };
      const isSelected = selectedSiswa === s.id;
      return `
        <tr onclick="selectDudikaMonitorSiswa('${s.id}')" class="cursor-pointer transition ${isSelected ? 'bg-violet-50/90 ring-1 ring-inset ring-violet-300' : 'hover:bg-slate-50/80'}">
          <td class="py-3 pl-4 pr-2">
            <div class="flex items-center gap-2.5">
              <div class="w-8 h-8 rounded-full ${isSelected ? 'bg-violet-600 text-white' : 'bg-amber-100 text-amber-800'} font-bold text-[11px] flex items-center justify-center shrink-0">
                ${getInitials(s.name)}
              </div>
              <div class="min-w-0">
                <div class="font-bold text-slate-800 truncate">${s.name}</div>
                <div class="text-[11px] text-slate-400 truncate">${s.kelas || "-"} • Guru: ${s.guru || "-"}</div>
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
    }).join("") || `<tr><td colspan="6" class="p-6 text-center text-slate-400">Belum ada siswa PKL di instansi Anda.</td></tr>`;

    renderDudikaRekapPagination(filteredSiswa.length, dudikaMonitorState.page);
  }

  // PANEL KANAN: Log Presensi Harian
  let logEntries = periodEntries;
  if (selectedSiswa !== "all") logEntries = logEntries.filter(([, a]) => a.siswaId === selectedSiswa);
  if (searchLog) {
    logEntries = logEntries.filter(([, a]) =>
      (a.nama || "").toLowerCase().includes(searchLog) ||
      (a.kelas || "").toLowerCase().includes(searchLog)
    );
  }

  updateAbsenPeriodBadge("dudika", logEntries.length, dudikaPeriodRange);

  const badgeEl = document.getElementById("dudikaSelectedSiswaLogBadge");
  if (badgeEl) {
    if (selectedSiswa !== "all") {
      const sObj = mySiswa.find(s => s.id === selectedSiswa);
      badgeEl.classList.remove("hidden");
      badgeEl.classList.add("inline-flex");
      badgeEl.innerHTML = `<span>${sObj?.name || selectedSiswa}</span> <button type="button" onclick="selectDudikaMonitorSiswa('all')" class="hover:text-rose-600 font-extrabold">✕</button>`;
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

  const page = state.pageState.dudika_absen;
  const pagedLogs = logEntries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  document.getElementById("dudikaAbsensiTable").innerHTML = pagedLogs.map(([attKey, a]) => `
    <tr class="hover:bg-slate-50/80 transition">
      <td class="py-3 pl-4 pr-2">
        <div class="font-bold text-slate-800 leading-snug">${a.nama || "-"}</div>
        <div class="text-[10px] text-slate-400">${a.kelas || "-"}</div>
        <div class="text-[11px] font-semibold text-violet-700 mt-0.5">${a.waktu || "-"}</div>
      </td>
      <td class="py-3 px-2">${renderAbsenBadgeWithTimeStatus(a)}</td>
      <td class="py-3 px-2">${renderLocationCellHTML(a)}</td>
      <td class="py-3 pr-4 pl-2 text-center">${renderPhotoCellHTML(attKey, a)}</td>
    </tr>
  `).join("") || `<tr><td colspan="4" class="p-6 text-center text-slate-400">Tidak ada data absensi pada filter ini.</td></tr>`;

  renderPaginationControls("dudikaAbsenPagination", "dudika_absen", logEntries.length, page);
}

export function renderDudikaJurnalTab() {
  const u = state.currentUser;
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const mySiswa = allUsers.filter(x => x.role === "siswa" && x.tempat === u.tempat);
  const mySiswaIds = new Set(mySiswa.map(s => s.id));
  const selectedSiswa = document.getElementById("dudikaFilterJurnalSiswa")?.value || "all";
  const sortBy = document.getElementById("dudikaJurnalSort")?.value || "date_desc";
  const search = (document.getElementById("dudikaJurnalSearch")?.value || "").toLowerCase();

  let jurnalList = Object.values(state.dbCache.journals || {}).filter(j => mySiswaIds.has(j.siswaId));
  if (selectedSiswa !== "all") jurnalList = jurnalList.filter(j => j.siswaId === selectedSiswa);
  if (search) {
    jurnalList = jurnalList.filter(j =>
      (j.siswaName || "").toLowerCase().includes(search) ||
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
    if (sortBy === "paraf_asc") return Number(Boolean(a.parafDudika)) - Number(Boolean(b.parafDudika));
    return 0;
  });

  const pendingJournals = jurnalList.filter(j => !j.parafDudika);
  const pendingCountEl = document.getElementById("dudikaPendingJurnalCount");
  const bulkBtn = document.getElementById("btnParafSemuaDudika");
  if (pendingCountEl) pendingCountEl.textContent = pendingJournals.length;
  if (bulkBtn) {
    bulkBtn.disabled = pendingJournals.length === 0;
    bulkBtn.classList.toggle("opacity-50", pendingJournals.length === 0);
  }

  const page = state.pageState.dudika_jurnal;
  const pagedList = jurnalList.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  document.getElementById("dudikaJurnalTable").innerHTML = pagedList.map(j => {
    const sObj = state.dbCache.users[`siswa_${j.siswaId}`] || {};
    return `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="p-3.5 pl-5 font-bold text-slate-800">${j.siswaName}</td>
        <td class="p-3.5"><span class="px-2.5 py-0.5 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-600">${sObj.kelas || "-"}</span></td>
        <td class="p-3.5 whitespace-nowrap font-medium">${j.tanggal}</td>
        <td class="p-3.5">
          <div class="text-slate-700">${j.kegiatan}</div>
          ${j.alat ? `<div class="text-[11px] text-slate-400 mt-0.5">Alat: ${j.alat}</div>` : ""}
        </td>
        <td class="p-3.5 text-center">${renderJurnalPhotoCellHTML(j)}</td>
        <td class="p-3.5 pr-5">
          ${j.parafDudika
            ? '<span class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70">✓ Sudah Diparaf</span>'
            : `<button onclick="parafJurnalDudika('${j.id}')" class="bg-violet-600 hover:bg-violet-700 text-white px-3 py-1 rounded-lg text-[11px] font-bold transition">✓ Beri Paraf</button>`
          }
        </td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="6" class="p-6 text-center text-slate-400">Belum ada logbook kegiatan siswa.</td></tr>`;

  renderPaginationControls("dudikaJurnalPagination", "dudika_jurnal", jurnalList.length, page);
}

export async function parafJurnalDudika(jId, syncCallback) {
  // PATCH parsial: hanya mengirim parafDudika: true (tidak kirim ulang foto base64!)
  await dbPatch(`journals/${jId}`, { parafDudika: true });
  if (syncCallback) await syncCallback(true);
}

export async function parafSemuaJurnalDudika(syncCallback) {
  const u = state.currentUser;
  if (!u || u.role !== "dudika") return;
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const mySiswaIds = new Set(allUsers.filter(x => x.role === "siswa" && x.tempat === u.tempat).map(s => s.id));
  const selectedSiswa = document.getElementById("dudikaFilterJurnalSiswa")?.value || "all";

  let targetJournals = Object.values(state.dbCache.journals || {}).filter(j =>
    mySiswaIds.has(j.siswaId) && !j.parafDudika
  );
  if (selectedSiswa !== "all") targetJournals = targetJournals.filter(j => j.siswaId === selectedSiswa);

  if (targetJournals.length === 0) {
    showPopupAlert("Sudah Diparaf Semua", "Seluruh jurnal pada filter ini sudah memiliki paraf DUDIKA.", "info");
    return;
  }

  const ok = await showPopupConfirm(
    "Paraf Semua Jurnal Siswa?",
    `Anda akan memberikan paraf persetujuan pada ${targetJournals.length} logbook kegiatan sekaligus.
Lanjutkan?`,
    `Ya, Paraf ${targetJournals.length} Jurnal`,
    "warning"
  );
  if (!ok) return;

  // Multi-path PATCH parsial: hemat bandwidth upload
  const patchMap = {};
  targetJournals.forEach(j => {
    patchMap[`${j.id}/parafDudika`] = true;
  });

  await dbPatch("journals", patchMap);
  showPopupAlert("Paraf Massal Berhasil", `${targetJournals.length} logbook kegiatan siswa berhasil diparaf sekaligus.`, "success");
  if (syncCallback) await syncCallback(true);
}
