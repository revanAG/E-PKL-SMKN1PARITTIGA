// =========================================================================
// MODUL GURU PEMBIMBING: MONITORING, VERIFIKASI JURNAL & PENILAIAN
// =========================================================================
import { PAGE_SIZE, state } from './config.js';
import { dbPut, dbPatch, invalidateUsersCache, isUserOnline } from './firebase.js';
import { getPimpinanByTempat } from './auth.js';
import {
  getInitials, showPopupAlert, showPopupConfirm, showPopupPrompt,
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

export function renderGuru() {
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const mySiswa = allUsers.filter(u => u.role === "siswa" && u.guru === state.currentUser.name);

  const onlineCount = mySiswa.filter(s => isUserOnline("siswa", s.id)).length;
  const pdfCount = mySiswa.filter(s => state.dbCache.reportsMeta[s.id]?.fileName).length;
  const gradedCount = mySiswa.filter(s => state.dbCache.grades[s.id]?.guruScore != null).length;

  document.getElementById("guruStatTotalSiswa").textContent = mySiswa.length;
  document.getElementById("guruStatOnlineSiswa").textContent = onlineCount;
  document.getElementById("guruStatPdfCount").textContent = pdfCount;
  document.getElementById("guruStatPdfSub").textContent = `Dari ${mySiswa.length} siswa`;
  document.getElementById("guruStatGradedCount").textContent = gradedCount;
  document.getElementById("guruStatGradedSub").textContent = `Dari ${mySiswa.length} siswa`;

  const badgeGuru = document.getElementById("badgeGuruCount");
  if (badgeGuru) badgeGuru.textContent = mySiswa.length;
  const badgeGuruGraded = document.getElementById("badgeGuruGradedCount");
  if (badgeGuruGraded) badgeGuruGraded.textContent = `${gradedCount}/${mySiswa.length}`;

  const selectEl = document.getElementById("guruSelectSiswa");
  const prevSelected = selectEl.value;
  selectEl.innerHTML = mySiswa.map(s => `<option value="${s.id}">${s.name} (${s.kelas || "-"} - ${s.tempat || "-"})</option>`).join("");
  if (prevSelected && mySiswa.some(s => s.id === prevSelected)) selectEl.value = prevSelected;
  prefillGuruGradeForm();

  const siswaFilterOpts = `<option value="all">Semua Siswa Bimbingan (${mySiswa.length})</option>` +
    mySiswa.slice().sort((a, b) => (a.name || "").localeCompare(b.name || "")).map(s => `<option value="${s.id}">${s.name} (${s.kelas || "-"})</option>`).join("");

  const filterAbsenEl = document.getElementById("guruFilterAbsenSiswa");
  if (filterAbsenEl) {
    const prevAbsen = filterAbsenEl.value || "all";
    filterAbsenEl.innerHTML = siswaFilterOpts;
    filterAbsenEl.value = prevAbsen;
  }

  const filterJurnalEl = document.getElementById("guruFilterJurnalSiswa");
  if (filterJurnalEl) {
    const prevJurnal = filterJurnalEl.value || "all";
    filterJurnalEl.innerHTML = siswaFilterOpts;
    filterJurnalEl.value = prevJurnal;
  }

  renderGuruSiswaTable();
  renderGuruPenilaianTable();
  renderGuruAbsensi();
  renderGuruJurnalTable();
}

export function prefillGuruGradeForm() {
  const siswaId = document.getElementById("guruSelectSiswa")?.value;
  const inputEl = document.getElementById("guruInputNilai");
  if (!siswaId || !inputEl) return;
  const g = state.dbCache.grades[siswaId] || {};
  inputEl.value = g.guruScore != null ? g.guruScore : "";
}

export function selectSiswaForGuruGrade(siswaId) {
  const selectEl = document.getElementById("guruSelectSiswa");
  if (selectEl) {
    selectEl.value = siswaId;
    prefillGuruGradeForm();
    document.getElementById("guruInputNilai")?.focus();
  }
}

export function renderGuruPenilaianTable() {
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const search = (document.getElementById("guruPenilaianSearch")?.value || "").toLowerCase();
  let list = allUsers.filter(u => u.role === "siswa" && u.guru === state.currentUser.name);

  if (search) {
    list = list.filter(s =>
      (s.name || "").toLowerCase().includes(search) ||
      (s.kelas || "").toLowerCase().includes(search) ||
      (s.tempat || "").toLowerCase().includes(search)
    );
  }
  list.sort((a, b) => (a.name || "").localeCompare(b.name || ""));

  const page = state.pageState.guru_penilaian;
  const pagedList = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const tbody = document.getElementById("guruPenilaianTable");
  if (!tbody) return;

  tbody.innerHTML = pagedList.map(s => {
    const g = state.dbCache.grades[s.id] || {};
    const nD = g.dudikaAvg ?? "-";
    const nG = g.guruScore ?? "-";
    const nA = (nD !== "-" && nG !== "-") ? ((nD * 0.6) + (nG * 0.4)).toFixed(1) : "-";
    const isGraded = nG !== "-";

    return `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="py-3.5 pl-5 pr-3 font-bold text-slate-800">${s.name}</td>
        <td class="py-3.5 px-3"><span class="px-2.5 py-0.5 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-600">${s.kelas || "-"}</span></td>
        <td class="py-3.5 px-3 font-medium text-slate-700">${s.tempat || "-"}</td>
        <td class="py-3.5 px-3 text-center">${renderGradePillHTML(nD)}</td>
        <td class="py-3.5 px-3 text-center">${renderGradePillHTML(nG)}</td>
        <td class="py-3.5 px-3 text-center">${renderGradePillHTML(nA)}</td>
        <td class="py-3.5 pr-5 px-3 text-center">
          <button type="button" onclick="selectSiswaForGuruGrade('${s.id}')" class="${isGraded ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200/80' : 'bg-violet-600 hover:bg-violet-700 text-white'} font-bold text-[11px] px-3 py-1 rounded-lg transition">
            ${isGraded ? '✎ Edit' : '+ Input'}
          </button>
        </td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="7" class="p-6 text-center text-slate-400">Tidak ada siswa bimbingan yang cocok.</td></tr>`;

  renderPaginationControls("guruPenilaianPagination", "guru_penilaian", list.length, page);
}

export function renderGuruSiswaTable() {
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const search = (document.getElementById("guruSiswaSearch")?.value || "").toLowerCase();
  const sortBy = document.getElementById("guruSiswaSort")?.value || "name_asc";

  let mySiswa = allUsers.filter(u => u.role === "siswa" && u.guru === state.currentUser.name);

  if (search) {
    mySiswa = mySiswa.filter(s =>
      (s.name || "").toLowerCase().includes(search) ||
      (s.kelas || "").toLowerCase().includes(search) ||
      (s.tempat || "").toLowerCase().includes(search)
    );
  }

  mySiswa.sort((a, b) => {
    if (sortBy === "name_asc") return (a.name || "").localeCompare(b.name || "");
    if (sortBy === "name_desc") return (b.name || "").localeCompare(a.name || "");
    if (sortBy === "kelas_asc") return (a.kelas || "").localeCompare(b.kelas || "") || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "tempat_asc") return (a.tempat || "").localeCompare(b.tempat || "") || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "online_desc") return Number(isUserOnline("siswa", b.id)) - Number(isUserOnline("siswa", a.id));
    if (sortBy === "nilai_guru_desc") return (state.dbCache.grades[b.id]?.guruScore ?? -1) - (state.dbCache.grades[a.id]?.guruScore ?? -1);
    return 0;
  });

  const infoEl = document.getElementById("guruFilteredInfo");
  if (infoEl) infoEl.textContent = `${mySiswa.length} Siswa`;

  const page = state.pageState.guru_siswa;
  const pagedList = mySiswa.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  document.getElementById("guruSiswaListTable").innerHTML = pagedList.map(s => {
    const g = state.dbCache.grades[s.id] || {};
    const hadirCount = Object.values(state.dbCache.attendance || {}).filter(a => a.siswaId === s.id && a.tipe === "Masuk").length;
    const pimpinan = getPimpinanByTempat(s.tempat);
    const encodedTempat = encodeURIComponent(s.tempat || "");

    return `
      <tr class="hover:bg-slate-50/80 transition">
        <td class="py-3.5 pl-5 pr-3">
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
          <div class="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5">
            <span>Pimpinan: <strong>${pimpinan || "Belum diisi"}</strong></span>
            <button type="button" onclick="editPimpinanDudikaFromGuru('${encodedTempat}')" class="text-violet-700 hover:underline font-bold" title="Input/Edit Nama Pimpinan DUDIKA">✎</button>
          </div>
        </td>
        <td class="py-3.5 px-3">${renderAttendanceProgressHTML(hadirCount)}</td>
        <td class="py-3.5 px-3 text-center">${renderReportActionCell(s.id)}</td>
        <td class="py-3.5 px-3 text-center">${renderGradePillHTML(g.dudikaAvg ?? "-")}</td>
        <td class="py-3.5 pr-5 px-3 text-center">${renderGradePillHTML(g.guruScore ?? "-")}</td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="7" class="p-6 text-center text-slate-400">Tidak ada siswa bimbingan yang cocok.</td></tr>`;

  renderPaginationControls("guruSiswaPagination", "guru_siswa", mySiswa.length, page);
}

export async function editPimpinanDudikaFromGuru(encodedTempat, syncCallback) {
  const tempatName = decodeURIComponent(encodedTempat || "");
  if (!tempatName) return;

  const currentPimpinan = getPimpinanByTempat(tempatName);
  const inputVal = await showPopupPrompt(currentPimpinan, {
    title: `Pimpinan DUDIKA — ${tempatName}`,
    desc: "Masukkan atau perbarui nama Pimpinan DUDIKA / Instansi tempat siswa PKL:",
    placeholder: "Contoh: Bpk. Ahmad Fauzi, S.T.",
    okLabel: "Simpan Pimpinan"
  });
  if (inputVal === null) return;

  const cleanPimpinan = inputVal.trim();
  const userUpdates = {};
  for (const [key, u] of Object.entries(state.dbCache.users || {})) {
    if (!u) continue;
    if (u.role === "dudika" && u.tempat === tempatName) {
      userUpdates[key] = { ...u, pimpinan: cleanPimpinan };
    } else if (u.role === "siswa" && u.tempat === tempatName) {
      userUpdates[key] = { ...u, pimpinanDudika: cleanPimpinan };
    }
  }

  if (Object.keys(userUpdates).length > 0) {
    await dbPatch("users", userUpdates);
    invalidateUsersCache();
    showPopupAlert("Pimpinan DUDIKA Disimpan", `Nama Pimpinan DUDIKA untuk "${tempatName}" berhasil diperbarui.`, "success");
    if (syncCallback) await syncCallback(true);
  }
}

const REKAP_SISWA_PAGE_SIZE = 10;
const monitorAbsenState = {
  guruPage: 1,
  selectedSiswaId: "all"
};

function renderRekapSiswaPagination(containerId, totalItems, currentPage, onPageFnName) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const totalPages = Math.max(1, Math.ceil(totalItems / REKAP_SISWA_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * REKAP_SISWA_PAGE_SIZE + 1;
  const endIdx = Math.min(safePage * REKAP_SISWA_PAGE_SIZE, totalItems);

  container.innerHTML = `
    <span class="text-slate-500 font-medium">Menampilkan <strong>${startIdx}–${endIdx}</strong> dari <strong>${totalItems}</strong> siswa (10/hal)</span>
    <div class="inline-flex items-center gap-1.5">
      <button type="button" ${safePage <= 1 ? "disabled" : ""} onclick="${onPageFnName}(${safePage - 1})"
        class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-semibold text-slate-600 disabled:opacity-40 hover:bg-slate-100 transition">‹ Prev</button>
      <span class="px-2.5 py-1 rounded-lg bg-violet-50 text-violet-700 font-bold">Hal ${safePage}/${totalPages}</span>
      <button type="button" ${safePage >= totalPages ? "disabled" : ""} onclick="${onPageFnName}(${safePage + 1})"
        class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-semibold text-slate-600 disabled:opacity-40 hover:bg-slate-100 transition">Next ›</button>
    </div>
  `;
}

window.changeGuruRekapSiswaAbsenPage = function(newPage) {
  monitorAbsenState.guruPage = newPage;
  renderGuruAbsensi();
};

window.selectGuruMonitorSiswa = function(siswaId) {
  monitorAbsenState.selectedSiswaId = (monitorAbsenState.selectedSiswaId === siswaId) ? "all" : siswaId;
  const filterSelect = document.getElementById("guruFilterAbsenSiswa");
  if (filterSelect) filterSelect.value = monitorAbsenState.selectedSiswaId;
  state.pageState.guru_absen = 1;
  renderGuruAbsensi();
};

window.filterRekapSiswaAbsen = function(role) {
  if (role === "guru") {
    monitorAbsenState.guruPage = 1;
    renderGuruAbsensi();
  } else if (role === "dudika") {
    window.changeDudikaRekapSiswaAbsenPage?.(1);
  } else if (role === "admin") {
    window.changeAdminRekapSiswaAbsenPage?.(1);
  }
};

export function renderGuruAbsensi() {
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const myGuruName = normStr(state.currentUser.name);
  const mySiswa = allUsers.filter(u => u.role === "siswa" && normStr(u.guru) === myGuruName);
  const mySiswaIds = new Set(mySiswa.map(s => s.id));

  const filterSelect = document.getElementById("guruFilterAbsenSiswa");
  const selectedSiswa = filterSelect?.value || "all";
  monitorAbsenState.selectedSiswaId = selectedSiswa;

  const sortBy = document.getElementById("guruAbsenSort")?.value || "date_desc";
  const searchLog = (document.getElementById("guruAbsenSearch")?.value || "").toLowerCase();
  const searchRekap = (document.getElementById("guruRekapSiswaAbsenSearch")?.value || "").toLowerCase();

  const guruPeriodRange = resolveAbsenDateRange("guru");
  const periodEntries = Object.entries(state.dbCache.attendance || {}).filter(([attKey, a]) =>
    a && mySiswaIds.has(a.siswaId) && matchesAbsenDateFilter(a, attKey, "guru", guruPeriodRange)
  );

  // PANEL KIRI: Rekap per Siswa Binaan (10 data/halaman)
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
      (s.kelas || "").toLowerCase().includes(searchRekap) ||
      (s.tempat || "").toLowerCase().includes(searchRekap)
    );
  }

  const totalPages = Math.max(1, Math.ceil(filteredSiswa.length / REKAP_SISWA_PAGE_SIZE));
  if (monitorAbsenState.guruPage > totalPages) monitorAbsenState.guruPage = totalPages;
  const pagedSiswa = filteredSiswa.slice(
    (monitorAbsenState.guruPage - 1) * REKAP_SISWA_PAGE_SIZE,
    monitorAbsenState.guruPage * REKAP_SISWA_PAGE_SIZE
  );

  const rekapTbody = document.getElementById("guruRekapSiswaAbsenTable");
  if (rekapTbody) {
    rekapTbody.innerHTML = pagedSiswa.map(s => {
      const st = statsMap[s.id] || { masuk: 0, pulang: 0, izinSakit: 0, telat: 0 };
      const isSelected = selectedSiswa === s.id;
      return `
        <tr onclick="selectGuruMonitorSiswa('${s.id}')" class="cursor-pointer transition ${isSelected ? 'bg-violet-50/90 ring-1 ring-inset ring-violet-300' : 'hover:bg-slate-50/80'}">
          <td class="py-3 pl-4 pr-2">
            <div class="flex items-center gap-2.5">
              <div class="w-8 h-8 rounded-full ${isSelected ? 'bg-violet-600 text-white' : 'bg-violet-100 text-violet-700'} font-bold text-[11px] flex items-center justify-center shrink-0">
                ${getInitials(s.name)}
              </div>
              <div class="min-w-0">
                <div class="font-bold text-slate-800 truncate flex items-center gap-1.5">
                  <span>${s.name}</span>
                  ${isSelected ? '<span class="text-[10px] px-1.5 py-0.2 rounded bg-violet-600 text-white">Dipilih</span>' : ''}
                </div>
                <div class="text-[11px] text-slate-400 truncate">${s.kelas || "-"} • ${s.tempat || "-"}</div>
              </div>
            </div>
          </td>
          <td class="py-3 px-2 text-center">
            <span class="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70">${st.masuk}</span>
          </td>
          <td class="py-3 px-2 text-center">
            <span class="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200/70">${st.pulang}</span>
          </td>
          <td class="py-3 px-2 text-center">
            <span class="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full text-[11px] font-bold ${st.izinSakit > 0 ? 'bg-rose-50 text-rose-700 border border-rose-200/70' : 'bg-slate-100 text-slate-400'}">${st.izinSakit}</span>
          </td>
          <td class="py-3 px-2 text-center">
            <span class="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-full text-[11px] font-bold ${st.telat > 0 ? 'bg-amber-50 text-amber-700 border border-amber-200/70' : 'bg-slate-100 text-slate-400'}">${st.telat}</span>
          </td>
          <td class="py-3 pr-4 pl-2 text-right">${renderAttendanceProgressHTML(st.masuk)}</td>
        </tr>
      `;
    }).join("") || `<tr><td colspan="6" class="p-6 text-center text-slate-400">Tidak ada siswa bimbingan yang ditemukan.</td></tr>`;

    renderRekapSiswaPagination("guruRekapSiswaAbsenPagination", filteredSiswa.length, monitorAbsenState.guruPage, "changeGuruRekapSiswaAbsenPage");
  }

  // PANEL KANAN: Log Presensi Harian
  let logEntries = periodEntries;
  if (selectedSiswa !== "all") logEntries = logEntries.filter(([, a]) => a.siswaId === selectedSiswa);
  if (searchLog) {
    logEntries = logEntries.filter(([, a]) =>
      (a.nama || "").toLowerCase().includes(searchLog) ||
      (a.kelas || "").toLowerCase().includes(searchLog) ||
      (a.tempat || "").toLowerCase().includes(searchLog)
    );
  }

  updateAbsenPeriodBadge("guru", logEntries.length, guruPeriodRange);

  const badgeEl = document.getElementById("guruSelectedSiswaLogBadge");
  if (badgeEl) {
    if (selectedSiswa !== "all") {
      const sObj = mySiswa.find(s => s.id === selectedSiswa);
      badgeEl.classList.remove("hidden");
      badgeEl.classList.add("inline-flex");
      badgeEl.innerHTML = `<span>${sObj?.name || selectedSiswa}</span> <button type="button" onclick="selectGuruMonitorSiswa('all')" class="hover:text-rose-600 font-extrabold">✕</button>`;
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

  const page = state.pageState.guru_absen;
  const pagedLogs = logEntries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  document.getElementById("guruAbsensiTable").innerHTML = pagedLogs.map(([attKey, a]) => `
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
  `).join("") || `<tr><td colspan="4" class="p-6 text-center text-slate-400">Belum ada log presensi pada filter ini.</td></tr>`;

  renderPaginationControls("guruAbsenPagination", "guru_absen", logEntries.length, page);
}

export function renderGuruJurnalTable() {
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const mySiswa = allUsers.filter(u => u.role === "siswa" && u.guru === state.currentUser.name);
  const mySiswaIds = new Set(mySiswa.map(s => s.id));
  const selectedSiswa = document.getElementById("guruFilterJurnalSiswa")?.value || "all";
  const sortBy = document.getElementById("guruJurnalSort")?.value || "date_desc";
  const search = (document.getElementById("guruJurnalSearch")?.value || "").toLowerCase();

  let jurnalList = Object.values(state.dbCache.journals || {}).filter(j => mySiswaIds.has(j.siswaId));
  if (selectedSiswa !== "all") jurnalList = jurnalList.filter(j => j.siswaId === selectedSiswa);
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
    if (sortBy === "tempat_asc") return (a.tempat || "").localeCompare(b.tempat || "") || (b.tanggal || "").localeCompare(a.tanggal || "");
    if (sortBy === "status_asc") return (a.statusGuru || "Menunggu").localeCompare(b.statusGuru || "Menunggu");
    return 0;
  });

  const pendingJournals = jurnalList.filter(j => j.statusGuru !== "Disetujui");
  const pendingCountEl = document.getElementById("guruPendingJurnalCount");
  const bulkBtn = document.getElementById("btnVerifikasiSemuaGuru");
  if (pendingCountEl) pendingCountEl.textContent = pendingJournals.length;
  if (bulkBtn) {
    bulkBtn.disabled = pendingJournals.length === 0;
    bulkBtn.classList.toggle("opacity-50", pendingJournals.length === 0);
  }

  const page = state.pageState.guru_jurnal;
  const pagedList = jurnalList.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  document.getElementById("guruJurnalTable").innerHTML = pagedList.map(j => `
    <tr class="hover:bg-slate-50/80 transition">
      <td class="p-3.5 pl-5">
        <div class="font-bold text-slate-800">${j.siswaName}</div>
        <div class="text-[11px] text-slate-400">${j.tempat}</div>
      </td>
      <td class="p-3.5 whitespace-nowrap font-medium">${j.tanggal}</td>
      <td class="p-3.5">
        <div class="text-slate-700">${j.kegiatan}</div>
        ${j.catatanGuru ? `<div class="text-[11px] text-violet-700 italic mt-0.5">Catatan: "${j.catatanGuru}"</div>` : ""}
      </td>
      <td class="p-3.5 text-center">${renderJurnalPhotoCellHTML(j)}</td>
      <td class="p-3.5">${j.parafDudika ? '<span class="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700">✓ Diparaf</span>' : '<span class="text-slate-400">Belum</span>'}</td>
      <td class="p-3.5"><span class="px-2 py-0.5 rounded-lg text-[11px] font-bold ${j.statusGuru === 'Disetujui' ? 'bg-violet-50 text-violet-700' : j.statusGuru === 'Revisi' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}">${j.statusGuru || 'Menunggu'}</span></td>
      <td class="p-3.5 pr-5 whitespace-nowrap">
        <button onclick="verifikasiJurnal('${j.id}', 'Disetujui')" class="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold mr-1">✓ Setuju</button>
        <button onclick="verifikasiJurnal('${j.id}', 'Revisi')" class="bg-amber-500 hover:bg-amber-600 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold">↺ Revisi</button>
      </td>
    </tr>
  `).join("") || `<tr><td colspan="7" class="p-6 text-center text-slate-400">Belum ada jurnal siswa untuk ditampilkan.</td></tr>`;

  renderPaginationControls("guruJurnalPagination", "guru_jurnal", jurnalList.length, page);
}

export async function verifikasiJurnal(jId, status, syncCallback) {
  const j = state.dbCache.journals[jId];
  if (!j) return;
  const note = await showPopupPrompt(j.catatanGuru || "", {
    title: `Status Jurnal: ${status}`,
    desc: "Tambahkan catatan umpan balik untuk siswa (opsional):"
  });
  if (note === null) return;

  // PATCH parsial: hanya mengirim statusGuru & catatanGuru (tidak kirim ulang foto base64!)
  await dbPatch(`journals/${jId}`, { statusGuru: status, catatanGuru: note });
  if (syncCallback) await syncCallback(true);
}

export async function verifikasiSemuaJurnalGuru(syncCallback) {
  if (!state.currentUser || state.currentUser.role !== "guru") return;
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const mySiswaIds = new Set(allUsers.filter(u => u.role === "siswa" && u.guru === state.currentUser.name).map(s => s.id));
  const selectedSiswa = document.getElementById("guruFilterJurnalSiswa")?.value || "all";

  let targetJournals = Object.values(state.dbCache.journals || {}).filter(j =>
    mySiswaIds.has(j.siswaId) && j.statusGuru !== "Disetujui"
  );
  if (selectedSiswa !== "all") targetJournals = targetJournals.filter(j => j.siswaId === selectedSiswa);

  if (targetJournals.length === 0) {
    showPopupAlert("Sudah Terverifikasi", "Semua jurnal pada filter ini sudah berstatus Disetujui.", "info");
    return;
  }

  const ok = await showPopupConfirm(
    "Setujui Semua Jurnal Siswa?",
    `Anda akan menyetujui ${targetJournals.length} jurnal kegiatan sekaligus.
Lanjutkan verifikasi massal?`,
    `Ya, Setujui ${targetJournals.length} Jurnal`,
    "warning"
  );
  if (!ok) return;

  // Multi-path PATCH parsial: hanya mengubah field statusGuru per jurnal (hemat bandwidth)
  const patchMap = {};
  targetJournals.forEach(j => {
    patchMap[`${j.id}/statusGuru`] = "Disetujui";
  });

  await dbPatch("journals", patchMap);
  showPopupAlert("Verifikasi Massal Berhasil", `${targetJournals.length} jurnal kegiatan berhasil disetujui sekaligus.`, "success");
  if (syncCallback) await syncCallback(true);
}

export async function submitNilaiGuru(e, syncCallback) {
  e.preventDefault();
  const siswaId = document.getElementById("guruSelectSiswa").value;
  const score = Number(document.getElementById("guruInputNilai").value);
  await dbPatch(`grades/${siswaId}`, { guruScore: score });
  showPopupAlert("Nilai Disimpan", "Nilai Laporan & Bimbingan Guru berhasil disimpan.", "success");
  if (syncCallback) await syncCallback(true);
}
