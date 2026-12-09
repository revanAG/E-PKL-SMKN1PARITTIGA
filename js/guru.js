// =========================================================================
// MODUL GURU PEMBIMBING: MONITOR ABSENSI 2-KOLOM, PENILAIAN & VERIFIKASI JURNAL
// =========================================================================
import { PAGE_SIZE, GURU_REKAP_ABSEN_PAGE_SIZE, state } from './config.js';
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

function getMySiswaBimbingan() {
  const u = state.currentUser;
  if (!u) return [];
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const myNameNorm = String(u.name || "").trim().toLowerCase();
  return allUsers.filter(x => x.role === "siswa" && String(x.guru || "").trim().toLowerCase() === myNameNorm);
}

export function renderGuru() {
  const u = state.currentUser;
  if (!u) return;

  const mySiswa = getMySiswaBimbingan();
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
  const badgeGraded = document.getElementById("badgeGuruGradedCount");
  if (badgeGraded) badgeGraded.textContent = `${gradedCount}/${mySiswa.length}`;

  const selectEl = document.getElementById("guruSelectSiswa");
  if (selectEl) {
    const prev = selectEl.value;
    selectEl.innerHTML = mySiswa.map(s => `<option value="${s.id}">${s.name} (${s.kelas || "-"})</option>`).join("");
    if (prev && mySiswa.some(s => s.id === prev)) selectEl.value = prev;
    prefillGuruGradeForm();
  }

  const siswaFilterOpts = `<option value="all">Semua Siswa Bimbingan (${mySiswa.length})</option>` +
    mySiswa.slice().sort((a, b) => (a.name || "").localeCompare(b.name || ""))
      .map(s => `<option value="${s.id}">${s.name} (${s.kelas || "-"})</option>`).join("");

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

// =========================================================================
// TAB 1: DAFTAR SISWA BIMBINGAN
// =========================================================================
export function renderGuruSiswaTable() {
  const search = (document.getElementById("guruSiswaSearch")?.value || "").toLowerCase();
  const sortBy = document.getElementById("guruSiswaSort")?.value || "name_asc";
  let mySiswa = getMySiswaBimbingan();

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
  const allAttendance = Object.values(state.dbCache.attendance || {});

  document.getElementById("guruSiswaListTable").innerHTML = pagedList.map(s => {
    const g = state.dbCache.grades[s.id] || {};
    const hadirCount = allAttendance.filter(a => a && a.siswaId === s.id && a.tipe === "Masuk").length;
    const pimpinan = getPimpinanByTempat(s.tempat);
    const encTempat = encodeURIComponent(s.tempat || "");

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
          <div class="text-[11px] text-amber-700 flex items-center gap-1.5 mt-0.5">
            <span>Pimpinan: ${pimpinan || "Belum diisi"}</span>
            ${s.tempat ? `<button type="button" onclick="editPimpinanDudikaFromGuru('${encTempat}')" class="text-[10px] font-bold text-violet-700 hover:underline">✎ Edit</button>` : ""}
          </div>
        </td>
        <td class="py-3.5 px-3">${renderAttendanceProgressHTML(hadirCount)}</td>
        <td class="py-3.5 px-3 text-center">${renderReportActionCell(s.id)}</td>
        <td class="py-3.5 px-3 text-center">${renderGradePillHTML(g.dudikaAvg ?? "-")}</td>
        <td class="py-3.5 pr-5 px-3 text-center">${renderGradePillHTML(g.guruScore ?? "-")}</td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="7" class="p-6 text-center text-slate-400">Belum ada siswa bimbingan.</td></tr>`;

  renderPaginationControls("guruSiswaPagination", "guru_siswa", mySiswa.length, page);
}

export async function editPimpinanDudikaFromGuru(encodedTempat, syncCallback) {
  const tempat = decodeURIComponent(encodedTempat || "");
  if (!tempat) return;
  const currentPimpinan = getPimpinanByTempat(tempat);
  const newName = await showPopupPrompt(currentPimpinan, {
    title: `Pimpinan DUDIKA — ${tempat}`,
    desc: "Masukkan atau perbarui nama Pimpinan Instansi / Tempat PKL:",
    placeholder: "Contoh: Bpk. Ahmad Fauzi, S.T.",
    okLabel: "Simpan Pimpinan"
  });
  if (newName === null) return;

  const trimmed = newName.trim();
  const patchMap = {};
  for (const [key, u] of Object.entries(state.dbCache.users || {})) {
    if (!u) continue;
    if (u.role === "dudika" && u.tempat === tempat) patchMap[`${key}/pimpinan`] = trimmed;
    if (u.role === "siswa" && u.tempat === tempat) patchMap[`${key}/pimpinanDudika`] = trimmed;
  }

  if (Object.keys(patchMap).length > 0) {
    await dbPatch("users", patchMap);
    invalidateUsersCache();
    showPopupAlert("Berhasil Diperbarui", `Nama Pimpinan DUDIKA untuk ${tempat} disimpan.`, "success");
    if (syncCallback) await syncCallback(true);
  }
}

// =========================================================================
// TAB 2: PENILAIAN LAPORAN GURU
// =========================================================================
export function prefillGuruGradeForm() {
  const siswaId = document.getElementById("guruSelectSiswa")?.value;
  if (!siswaId) return;
  const g = state.dbCache.grades[siswaId] || {};
  const inp = document.getElementById("guruInputNilai");
  if (inp) inp.value = g.guruScore ?? "";
}

export function selectSiswaForGuruGrade(siswaId) {
  const sel = document.getElementById("guruSelectSiswa");
  if (sel) {
    sel.value = siswaId;
    prefillGuruGradeForm();
    document.getElementById("guruInputNilai")?.focus();
  }
}

export async function submitNilaiGuru(e, syncCallback) {
  e.preventDefault();
  const siswaId = document.getElementById("guruSelectSiswa").value;
  const guruScore = Number(document.getElementById("guruInputNilai").value);
  await dbPatch(`grades/${siswaId}`, { guruScore });
  showPopupAlert("Nilai Guru Tersimpan", `Nilai laporan & bimbingan (${guruScore}) berhasil disimpan.`, "success");
  if (syncCallback) await syncCallback(true);
}

export function renderGuruPenilaianTable() {
  const search = (document.getElementById("guruPenilaianSearch")?.value || "").toLowerCase();
  let list = getMySiswaBimbingan();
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
        <td class="py-3.5 px-3 text-slate-600">${s.tempat || "-"}</td>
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
  }).join("") || `<tr><td colspan="7" class="p-6 text-center text-slate-400">Tidak ada data siswa.</td></tr>`;

  renderPaginationControls("guruPenilaianPagination", "guru_penilaian", list.length, page);
}

// =========================================================================
// TAB 3: MONITOR ABSENSI 2-KOLOM (REKAP PER SISWA 10/HAL + LOG HARIAN)
// =========================================================================
export function renderGuruAbsensi() {
  renderGuruRekapAbsenPerSiswa();
  renderGuruAbsenLogTable();
}

export function selectSiswaForAbsenLog(siswaId) {
  const filterSelect = document.getElementById("guruFilterAbsenSiswa");
  if (filterSelect) {
    filterSelect.value = siswaId;
  }
  state.pageState.guru_absen = 1;
  renderGuruRekapAbsenPerSiswa();
  renderGuruAbsenLogTable();
}

export function renderGuruRekapAbsenPerSiswa() {
  const tbody = document.getElementById("guruRekapPerSiswaTable");
  if (!tbody) return;

  const mySiswa = getMySiswaBimbingan();
  const search = (document.getElementById("guruRekapAbsenSiswaSearch")?.value || "").toLowerCase();
  const sortBy = document.getElementById("guruRekapAbsenSiswaSort")?.value || "name_asc";
  const selectedSiswaId = document.getElementById("guruFilterAbsenSiswa")?.value || "all";

  const periodRange = resolveAbsenDateRange("guru");
  const allEntries = Object.entries(state.dbCache.attendance || {});

  const statsMap = {};
  mySiswa.forEach(s => {
    statsMap[s.id] = { masuk: 0, pulang: 0, sakit: 0, izin: 0, telat: 0 };
  });

  allEntries.forEach(([attKey, a]) => {
    if (!a || !statsMap[a.siswaId]) return;
    if (!matchesAbsenDateFilter(a, attKey, "guru", periodRange)) return;

    const st = statsMap[a.siswaId];
    if (a.tipe === "Masuk") st.masuk++;
    else if (a.tipe === "Pulang") st.pulang++;
    else if (a.tipe === "Sakit") st.sakit++;
    else if (a.tipe === "Izin" || a.tipe === "Dispensasi") st.izin++;

    if (a.isLate || (a.statusWaktu && a.statusWaktu.toLowerCase().includes("telat"))) {
      st.telat++;
    }
  });

  let filteredSiswa = mySiswa.slice();
  if (search) {
    filteredSiswa = filteredSiswa.filter(s =>
      (s.name || "").toLowerCase().includes(search) ||
      (s.kelas || "").toLowerCase().includes(search) ||
      (s.tempat || "").toLowerCase().includes(search)
    );
  }

  filteredSiswa.sort((a, b) => {
    const stA = statsMap[a.id];
    const stB = statsMap[b.id];
    if (sortBy === "name_asc") return (a.name || "").localeCompare(b.name || "");
    if (sortBy === "name_desc") return (b.name || "").localeCompare(a.name || "");
    if (sortBy === "hadir_desc") return stB.masuk - stA.masuk || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "hadir_asc") return stA.masuk - stB.masuk || (a.name || "").localeCompare(b.name || "");
    if (sortBy === "sakit_izin_desc") return (stB.sakit + stB.izin) - (stA.sakit + stA.izin);
    return 0;
  });

  const page = state.pageState.guru_absen_rekap || 1;
  const pagedList = filteredSiswa.slice((page - 1) * GURU_REKAP_ABSEN_PAGE_SIZE, page * GURU_REKAP_ABSEN_PAGE_SIZE);

  tbody.innerHTML = pagedList.map(s => {
    const st = statsMap[s.id];
    const isSelected = selectedSiswaId === s.id;
    return `
      <tr onclick="selectSiswaForAbsenLog('${isSelected ? "all" : s.id}')" class="cursor-pointer transition ${isSelected ? 'bg-violet-50/90 ring-1 ring-inset ring-violet-300' : 'hover:bg-slate-50/90'}">
        <td class="py-3 pl-4 pr-2">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-full ${isSelected ? 'bg-violet-600 text-white' : 'bg-violet-100 text-violet-700'} font-bold text-[11px] flex items-center justify-center shrink-0">
              ${getInitials(s.name)}
            </div>
            <div class="min-w-0">
              <div class="font-bold text-slate-800 truncate flex items-center gap-1.5">
                <span>${s.name}</span>
                ${isUserOnline("siswa", s.id) ? '<span class="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Online"></span>' : ''}
              </div>
              <div class="text-[10px] text-slate-400 truncate">${s.kelas || "-"} • ${s.tempat || "-"}</div>
            </div>
          </div>
        </td>
        <td class="py-3 px-2 text-center">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200/70">${st.masuk}</span>
        </td>
        <td class="py-3 px-2 text-center">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200/70">${st.pulang}</span>
          ${st.telat > 0 ? `<div class="text-[9px] font-bold text-rose-600 mt-0.5">${st.telat}x Telat</div>` : ""}
        </td>
        <td class="py-3 px-2 text-center">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-bold ${st.sakit > 0 ? 'bg-rose-50 text-rose-700 border border-rose-200/70' : 'text-slate-400'}">${st.sakit}</span>
        </td>
        <td class="py-3 px-2 text-center">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-bold ${st.izin > 0 ? 'bg-violet-50 text-violet-700 border border-violet-200/70' : 'text-slate-400'}">${st.izin}</span>
        </td>
        <td class="py-3 px-2">${renderAttendanceProgressHTML(st.masuk)}</td>
        <td class="py-3 pr-4 pl-2 text-right">
          <span class="inline-flex items-center px-2 py-1 rounded-lg text-[10px] font-bold ${isSelected ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-violet-100 hover:text-violet-700'}">
            ${isSelected ? '✓ Aktif' : 'Lihat Log →'}
          </span>
        </td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="7" class="p-6 text-center text-slate-400">Tidak ada siswa bimbingan yang ditemukan.</td></tr>`;

  renderPaginationControls(
    "guruRekapPerSiswaPagination",
    "guru_absen_rekap",
    filteredSiswa.length,
    page,
    GURU_REKAP_ABSEN_PAGE_SIZE
  );
}

export function renderGuruAbsenLogTable() {
  const tbody = document.getElementById("guruAbsensiTable");
  if (!tbody) return;

  const mySiswa = getMySiswaBimbingan();
  const mySiswaIds = new Set(mySiswa.map(s => s.id));
  const selectedSiswa = document.getElementById("guruFilterAbsenSiswa")?.value || "all";
  const sortBy = document.getElementById("guruAbsenSort")?.value || "date_desc";
  const search = (document.getElementById("guruAbsenSearch")?.value || "").toLowerCase();

  const subEl = document.getElementById("guruLogHarianSubtitle");
  const resetBtn = document.getElementById("btnResetSelectedSiswaLog");
  if (selectedSiswa !== "all") {
    const sObj = mySiswa.find(s => s.id === selectedSiswa);
    if (subEl) subEl.innerHTML = `Filter siswa: <strong class="text-violet-700">${sObj ? sObj.name : selectedSiswa}</strong>`;
    if (resetBtn) resetBtn.classList.remove("hidden");
  } else {
    if (subEl) subEl.textContent = "Menampilkan semua log presensi siswa binaan";
    if (resetBtn) resetBtn.classList.add("hidden");
  }

  let entries = Object.entries(state.dbCache.attendance || {}).filter(([, a]) => a && mySiswaIds.has(a.siswaId));
  if (selectedSiswa !== "all") entries = entries.filter(([, a]) => a.siswaId === selectedSiswa);
  if (search) {
    entries = entries.filter(([, a]) =>
      (a.nama || "").toLowerCase().includes(search) ||
      (a.tempat || "").toLowerCase().includes(search) ||
      (a.tipe || "").toLowerCase().includes(search) ||
      (a.waktu || "").toLowerCase().includes(search)
    );
  }

  const guruPeriodRange = resolveAbsenDateRange("guru");
  entries = entries.filter(([attKey, a]) => matchesAbsenDateFilter(a, attKey, "guru", guruPeriodRange));
  updateAbsenPeriodBadge("guru", entries.length, guruPeriodRange);

  if (sortBy === "date_desc") {
    entries.reverse();
  } else if (sortBy !== "date_asc") {
    entries.sort(([, a], [, b]) => {
      if (sortBy === "name_asc") return (a.nama || "").localeCompare(b.nama || "");
      if (sortBy === "tipe_asc") return (a.tipe || "").localeCompare(b.tipe || "");
      return 0;
    });
  }

  const page = state.pageState.guru_absen || 1;
  const pagedList = entries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  tbody.innerHTML = pagedList.map(([attKey, a]) => `
    <tr class="hover:bg-slate-50/80 transition">
      <td class="py-3 pl-4 pr-2">
        <div class="font-bold text-slate-800 leading-snug">${a.nama || "-"}</div>
        <div class="text-[10px] text-slate-400 mt-0.5">${a.kelas || "-"} • ${a.tempat || "-"}</div>
        <div class="text-[11px] font-medium text-slate-600 mt-1"><i class="fa-regular fa-clock text-violet-500 mr-1"></i>${a.waktu || "-"}</div>
        <div class="mt-1">${renderLocationCellHTML(a)}</div>
      </td>
      <td class="py-3 px-2 align-top">${renderAbsenBadgeWithTimeStatus(a)}</td>
      <td class="py-3 pr-4 pl-2 text-right align-top">${renderPhotoCellHTML(attKey, a)}</td>
    </tr>
  `).join("") || `<tr><td colspan="3" class="p-6 text-center text-slate-400">Tidak ada log presensi pada filter/periode ini.</td></tr>`;

  renderPaginationControls("guruAbsenPagination", "guru_absen", entries.length, page);
}

// =========================================================================
// TAB 4: VERIFIKASI JURNAL SISWA
// =========================================================================
export function renderGuruJurnalTable() {
  const mySiswa = getMySiswaBimbingan();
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
    if (sortBy === "tempat_asc") return (a.tempat || "").localeCompare(b.tempat || "");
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
        <div class="text-[11px] text-slate-400">${j.tempat || "-"}</div>
      </td>
      <td class="p-3.5 whitespace-nowrap font-medium">${j.tanggal}</td>
      <td class="p-3.5">
        <div class="text-slate-700">${j.kegiatan}</div>
        ${j.alat ? `<div class="text-[11px] text-slate-400 mt-0.5">Alat: ${j.alat}</div>` : ""}
      </td>
      <td class="p-3.5 text-center">${renderJurnalPhotoCellHTML(j)}</td>
      <td class="p-3.5">${j.parafDudika ? '<span class="px-2 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700">✓ Diparaf</span>' : '<span class="text-slate-400">Belum</span>'}</td>
      <td class="p-3.5"><span class="px-2 py-0.5 rounded-lg text-[11px] font-bold ${j.statusGuru === 'Disetujui' ? 'bg-violet-50 text-violet-700' : j.statusGuru === 'Revisi' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}">${j.statusGuru || 'Menunggu'}</span></td>
      <td class="p-3.5 pr-5 whitespace-nowrap">
        <div class="inline-flex gap-1.5">
          <button onclick="verifikasiJurnal('${j.id}', 'Disetujui')" class="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold">✓ Setujui</button>
          <button onclick="verifikasiJurnal('${j.id}', 'Revisi')" class="bg-rose-600 hover:bg-rose-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-bold">✎ Revisi</button>
        </div>
      </td>
    </tr>
  `).join("") || `<tr><td colspan="7" class="p-6 text-center text-slate-400">Belum ada jurnal harian siswa.</td></tr>`;

  renderPaginationControls("guruJurnalPagination", "guru_jurnal", jurnalList.length, page);
}

export async function verifikasiJurnal(jId, statusGuru, syncCallback) {
  const j = state.dbCache.journals[jId];
  if (!j) return;
  const catatan = await showPopupPrompt(j.catatanGuru || "", {
    title: `Status Jurnal: ${statusGuru}`,
    desc: "Tambahkan catatan bimbingan untuk siswa (opsional):",
    placeholder: "Contoh: Laporan sudah sesuai kompetensi...",
    okLabel: "Simpan Validasi"
  });
  if (catatan === null) return;

  await dbPatch(`journals/${jId}`, { statusGuru, catatanGuru: catatan.trim() });
  if (syncCallback) await syncCallback(true);
}

export async function verifikasiSemuaJurnalGuru(syncCallback) {
  const mySiswa = getMySiswaBimbingan();
  const mySiswaIds = new Set(mySiswa.map(s => s.id));
  const selectedSiswa = document.getElementById("guruFilterJurnalSiswa")?.value || "all";

  let targetJournals = Object.values(state.dbCache.journals || {}).filter(j =>
    mySiswaIds.has(j.siswaId) && j.statusGuru !== "Disetujui"
  );
  if (selectedSiswa !== "all") targetJournals = targetJournals.filter(j => j.siswaId === selectedSiswa);

  if (targetJournals.length === 0) {
    showPopupAlert("Sudah Disetujui Semua", "Seluruh jurnal pada filter ini sudah berstatus Disetujui.", "info");
    return;
  }

  const ok = await showPopupConfirm(
    "Setujui Semua Jurnal Siswa?",
    `Anda akan menyetujui ${targetJournals.length} logbook kegiatan siswa sekaligus.\nLanjutkan?`,
    `Ya, Setujui ${targetJournals.length} Jurnal`,
    "warning"
  );
  if (!ok) return;

  const patchMap = {};
  targetJournals.forEach(j => {
    patchMap[`${j.id}/statusGuru`] = "Disetujui";
  });

  await dbPatch("journals", patchMap);
  showPopupAlert("Verifikasi Massal Berhasil", `${targetJournals.length} jurnal kegiatan siswa berhasil disetujui.`, "success");
  if (syncCallback) await syncCallback(true);
}
