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

export function renderDudikaAbsensi() {
  const u = state.currentUser;
  const allUsers = Object.values(state.dbCache.users || {}).filter(Boolean);
  const mySiswa = allUsers.filter(x => x.role === "siswa" && x.tempat === u.tempat);
  const mySiswaIds = new Set(mySiswa.map(s => s.id));
  const selectedSiswa = document.getElementById("dudikaFilterAbsenSiswa")?.value || "all";
  const sortBy = document.getElementById("dudikaAbsenSort")?.value || "date_desc";
  const search = (document.getElementById("dudikaAbsenSearch")?.value || "").toLowerCase();

  let entries = Object.entries(state.dbCache.attendance || {}).filter(([, a]) => mySiswaIds.has(a.siswaId));
  if (selectedSiswa !== "all") entries = entries.filter(([, a]) => a.siswaId === selectedSiswa);
  if (search) {
    entries = entries.filter(([, a]) =>
      (a.nama || "").toLowerCase().includes(search) ||
      (a.kelas || "").toLowerCase().includes(search)
    );
  }

  const dudikaPeriodRange = resolveAbsenDateRange("dudika");
  entries = entries.filter(([attKey, a]) => matchesAbsenDateFilter(a, attKey, "dudika", dudikaPeriodRange));
  updateAbsenPeriodBadge("dudika", entries.length, dudikaPeriodRange);

  if (sortBy === "date_desc") {
    entries.reverse();
  } else if (sortBy !== "date_asc") {
    entries.sort(([, a], [, b]) => {
      if (sortBy === "name_asc") return (a.nama || "").localeCompare(b.nama || "");
      if (sortBy === "name_desc") return (b.nama || "").localeCompare(a.nama || "");
      if (sortBy === "kelas_asc") return (a.kelas || "").localeCompare(b.kelas || "") || (a.nama || "").localeCompare(b.nama || "");
      if (sortBy === "tipe_asc") return (a.tipe || "").localeCompare(b.tipe || "") || (a.nama || "").localeCompare(b.nama || "");
      return 0;
    });
  }

  const page = state.pageState.dudika_absen;
  const pagedList = entries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  document.getElementById("dudikaAbsensiTable").innerHTML = pagedList.map(([attKey, a]) => `
    <tr class="hover:bg-slate-50/80 transition">
      <td class="p-3.5 pl-5">
        <div class="font-bold text-slate-800">${a.nama || "-"}</div>
        <div class="text-[11px] text-slate-400">${a.kelas || "-"}</div>
      </td>
      <td class="p-3.5">${renderAbsenBadgeWithTimeStatus(a)}</td>
      <td class="p-3.5 text-slate-600">${a.waktu || "-"}</td>
      <td class="p-3.5">${renderLocationCellHTML(a)}</td>
      <td class="p-3.5 pr-5 text-center">${renderPhotoCellHTML(attKey, a)}</td>
    </tr>
  `).join("") || `<tr><td colspan="5" class="p-6 text-center text-slate-400">Tidak ada data absensi pada filter/periode ini.</td></tr>`;

  renderPaginationControls("dudikaAbsenPagination", "dudika_absen", entries.length, page);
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
